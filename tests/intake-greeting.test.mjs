import { test } from "node:test";
import assert from "node:assert/strict";
import { answer, isSmallTalk } from "../src/agent.mjs";
import { accuracySchema } from "../src/accuracy.mjs";
import { seedIntake } from "../src/intake-facts.mjs";

const base = { photos: [], chat: { messages: [] }, selected: [], settings: {}, accuracyInput: accuracySchema.parse({}) };

test("greetings are small talk; real projects and short answers are not", () => {
  for (const text of ["hi", "Hi!", "hello there", "hey", "Good morning", "test", "thanks"]) assert.equal(isSmallTalk(text), true, text);
  for (const text of ["hi, I need a pantry", "Build a 30 in cabinet", "stairs", "not sure", "a staircase", "walnut shelf"]) assert.equal(isSmallTalk(text), false, text);
});

test("'hi' in a new chat asks what to build and never calls the planner", async () => {
  const reply = await answer({ ...base, text: "hi" }, { structured: () => { throw Error("the planner must not run for a greeting"); } });
  assert.equal(reply.stage, "explanation");
  assert.deepEqual(reply.questions, []);
  assert.equal(reply.quote, null);
  assert.match(reply.text, /what you would like to build/i);
});

test("the stair instructions are not sent unless a staircase has been entered", async () => {
  const seen = [];
  const structured = async (schema, request) => { seen.push(JSON.stringify(request.messages)); return { responseType: "quote", questions: [{ label: "What size is it?", placeholder: "", options: [] }], summary: "Shelf" }; };
  await answer({ ...base, text: "I need a floating shelf made" }, { structured });
  assert.ok(seen.length);
  assert.ok(seen.every((s) => !/stair structure|tread count|"stair"|treads/i.test(s)), "default chats must not mention stairs");
  seen.length = 0;
  const stairInput = accuracySchema.parse({ stair: { scope: "new_structure", treads: 12 } });
  await answer({ ...base, text: "I need a floating shelf made", accuracyInput: stairInput }, { structured });
  assert.ok(seen.some((s) => /stair structure/i.test(s)), "a chat with stair details still gets the stair instructions");
});

test("an empty plan for a vague message is a question, not 'ready'", async () => {
  const reply = await answer({ ...base, text: "make me one" }, { structured: async () => ({ responseType: "quote", questions: [], summary: "" }) });
  assert.equal(reply.stage, "explanation");
  assert.match(reply.text, /what would you like to build/i);
});

test("a real project with no questions still reaches ready", async () => {
  const reply = await answer({ ...base, text: "Build a 30 in wide, 84 in tall painted birch pantry in Burnaby" }, { structured: async () => ({ responseType: "quote", questions: [], summary: "Painted birch pantry cabinet, Burnaby" }) });
  assert.equal(reply.stage, "ready");
});

test("a second turn of a pantry chat still gets no stair instructions, even though it says '30 in wide'", async () => {
  const chat = { messages: [{ role: "user", text: "Pantry cabinet, 30 in wide, 84 in tall, painted birch" }, { role: "assistant", stage: "clarify", questions: [{ label: "Is it freestanding?", placeholder: "", options: [] }], text: "Is it freestanding?" }] };
  const accuracyInput = accuracySchema.parse(seedIntake(accuracySchema.parse({}), chat.messages));
  const seen = [];
  await answer({ ...base, chat, accuracyInput, text: "Built in, Burnaby" }, { structured: async (schema, request) => { seen.push(JSON.stringify(request.messages)); return { responseType: "quote", questions: [], summary: "Painted birch pantry" }; } });
  assert.ok(seen.length && seen.every((s) => !/stair structure|tread count|"stair"/i.test(s)));
});

test("a routing result with null for unused fields is accepted and the nulls are dropped", async () => {
  const { chatActionSchema, supportedChatAction } = await import("../src/chat-actions.mjs");
  const parsed = chatActionSchema.parse({ action: "question", clarification: null, recalculate: null, materials: null, totalHours: null, labor: null, fixedPrice: null, settings: null, procurement: null, removeMaterials: null });
  const out = supportedChatAction(parsed, "what would oak cost?", { quote: { materials: [], labor: [], settings: {} } });
  assert.equal(out.action, "question");
  assert.ok(!out.totalHours && !out.fixedPrice && !out.settings && !out.procurement);
});
