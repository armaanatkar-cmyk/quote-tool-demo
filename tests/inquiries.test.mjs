import { test } from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../src/server.mjs";
import { createStore } from "../src/store.mjs";
import { chatFromRecord, inquiryFromRecord, isQuoteRecordType } from "../src/inquiries.mjs";

const quoteType = { id: "type-quote", fields: [{ key: "full_name" }, { key: "project_description" }, { key: "service_type" }] };
const hiringType = { id: "type-hire", fields: [{ key: "nombre" }, { key: "email" }] };

const record = {
  id: "rec1",
  is_test: false,
  created_at: "2026-06-13T21:15:44.134Z",
  values: {
    full_name: "Maya Chen",
    email_address: "maya@example.com",
    phone_number: "6045550100",
    service_type: "Custom Carpentry & Built-Ins",
    project_location: "Burnaby",
    project_description: "Floor-to-ceiling pantry.",
    has_existing_damage: false,
    extra_note: "Call after 5.",
  },
};

test("quote records become inquiries and hiring forms stay out", () => {
  assert.equal(isQuoteRecordType(quoteType), true);
  assert.equal(isQuoteRecordType(hiringType), false);
  const inquiry = inquiryFromRecord(record, "New Request");
  assert.equal(inquiry.id, "intake_rec1");
  assert.equal(inquiry.data.from, "Maya Chen");
  assert.equal(inquiry.data.fromEmail, "maya@example.com");
  assert.equal(inquiry.data.subject, "Custom Carpentry & Built-Ins — Burnaby");
  assert.equal(inquiry.data.stage, "New Request");
  const chat = chatFromRecord(record);
  assert.equal(chat[0].role, "bot");
  assert.match(chat[0].text, /Hi there!/);
  assert.ok(chat.some((turn) => turn.role === "bot" && turn.text === "Welcome! What's your full name?"));
  assert.ok(chat.some((turn) => turn.role === "them" && turn.text === "Maya Chen"));
  assert.ok(chat.some((turn) => turn.role === "bot" && turn.text.includes("Maya Chen")));
  assert.ok(chat.some((turn) => turn.role === "them" && turn.text === "Floor-to-ceiling pantry."));
  assert.ok(chat.some((turn) => turn.role === "them" && turn.text === "No"));
  assert.ok(chat.some((turn) => turn.role === "them" && turn.text === "Call after 5."));
  assert.match(chat.at(-1).text, /Thank you, Maya Chen!/);
  assert.equal(chat.some((turn) => turn.text.startsWith("Stage:")), false);
});

const page = (payload) => ({ ok: true, status: 200, json: async () => ({ success: true, data: payload }) });

test("the inquiries API imports older Intake submissions and keeps local read state", async () => {
  const previous = process.env.INTAKE_API_KEY;
  process.env.INTAKE_API_KEY = "test-key";
  const realFetch = global.fetch;
  const records = [record, { id: "test", is_test: true, values: record.values, created_at: record.created_at }];
  global.fetch = async (url, init) => {
    const target = String(url);
    if (!target.includes("intake.example.com")) return realFetch(url, init);
    assert.equal(init.headers.Authorization, "Bearer test-key");
    if (target.includes("/record-types/type-quote/records")) return page({ records, pagination: { has_more: false } });
    if (target.includes("/record-types?")) return page({ record_types: [quoteType, hiringType], pagination: { has_more: false } });
    if (target.includes("/process-boards/board-1/cards")) return page({ cards: [{ phase: { name: "Qualifying" }, records: [{ record: { id: "rec1" } }] }], pagination: { has_more: false } });
    if (target.includes("/process-boards?")) return page({ process_boards: [{ id: "board-1" }], pagination: { has_more: false } });
    throw new Error(`Unexpected ${target}`);
  };
  const store = await createStore(":memory:");
  const server = createApp({ store });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const first = await (await realFetch(`${base}/api/inquiries`)).json();
    assert.equal(first.inquiries.length, 1);
    assert.equal(first.inquiries[0].labels[0], "intake");
    assert.equal(first.inquiries[0].isRead, false);
    assert.equal(first.inquiries[0].stage, "Qualifying");
    assert.ok(first.inquiries[0].chat.some((turn) => turn.role === "them" && turn.text === "Maya Chen"));
    const id = first.inquiries[0].id;
    const saved = await realFetch(`${base}/api/inquiries/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ isRead: true, isStarred: true }) });
    assert.equal(saved.status, 200);
    const second = await (await realFetch(`${base}/api/inquiries`)).json();
    assert.equal(second.inquiries[0].isRead, true);
    assert.equal(second.inquiries[0].isStarred, true);
    assert.equal(second.inquiries[0].subject, first.inquiries[0].subject);
    records.push({
      id: "rec2",
      is_test: false,
      created_at: "2026-12-21T18:00:00.000Z",
      values: { ...record.values, full_name: "Andre Lewis", project_description: "Built-in media wall." },
    });
    const later = await (await realFetch(`${base}/api/inquiries`)).json();
    const fresh = later.inquiries.find((item) => item.id === "intake_rec2");
    assert.equal(later.inquiries.length, 2);
    assert.equal(fresh.isRead, false);
    assert.match(fresh.chat[0].text, /Hi there!/);
    assert.ok(fresh.chat.some((turn) => turn.role === "them" && turn.text === "Andre Lewis"));
    assert.ok(fresh.chat.some((turn) => turn.role === "them" && turn.text === "Built-in media wall."));
    assert.equal(later.inquiries.find((item) => item.id === id).isRead, true);
  } finally {
    global.fetch = realFetch;
    if (previous === undefined) delete process.env.INTAKE_API_KEY;
    else process.env.INTAKE_API_KEY = previous;
    server.close();
    await store.close();
  }
});
