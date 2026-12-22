import { test } from "node:test";
import assert from "node:assert/strict";
import { responseSchema } from "../src/agent.mjs";
test("new-project quote mode rejects the prose-only staircase response", () => {
  const prose = {
    reply: "Please provide staircase dimensions.",
    quote: null,
    questions: [],
  };
  assert.equal(responseSchema("quote").safeParse(prose).success, false);
  assert.equal(responseSchema("explanation").safeParse(prose).success, true);
});
test("quote mode accepts an organized scope draft without invented hours or prices", () => {
  const draft = {
    reply: "Draft needs dimensions.",
    questions: [],
    quote: {
      title: "Staircase rebuild",
      location: "Not supplied",
      assumptions: [
        "How many steps, and is this a full rebuild or tread replacement?",
      ],
      labor: [],
      materials: [
        {
          item: "Treads and risers",
          quantity: null,
          unit: "each",
          unitPrice: null,
          currency: "unknown",
          sourceId: null,
          excerpt: null,
        },
      ],
    },
  };
  assert.equal(responseSchema("quote").safeParse(draft).success, true);
});
test("clarification questions are short, structured and limited to three", () => {
  const response = {
    reply: "A few details will help.",
    quote: null,
    questions: [
      { label: "How many steps?", placeholder: "For example, 13", options: [] },
    ],
  };
  assert.equal(responseSchema("explanation").safeParse(response).success, true);
  assert.equal(
    responseSchema("explanation").safeParse({
      ...response,
      questions: Array(4).fill(response.questions[0]),
    }).success,
    false,
  );
  assert.equal(
    responseSchema("explanation").safeParse({
      ...response,
      reply: "x".repeat(801),
    }).success,
    false,
  );
});
test("clarification returns before research, quote generation, or review", async () => {
  const { answer } = await import("../src/agent.mjs");
  let calls = 0;
  const result = await answer(
    {
      text: "Rebuild a staircase",
      chat: { messages: [] },
      selected: [],
      settings: {},
      store: {},
    },
    {
      structured: async () => {
        calls++;
        return {
          responseType: "quote",
          questions: [
            { label: "How many steps?", placeholder: "13", options: [] },
          ],
          summary: "Staircase rebuild",
          queries: [],
          urls: [],
        };
      },
      research: () => {
        throw Error("Must not research during intake");
      },
      decide: () => {
        throw Error("Must not review during intake");
      },
    },
  );
  assert.equal(calls, 1);
  assert.equal(result.stage, "clarify");
  assert.equal(result.quote, null);
  assert.equal(result.sources.length, 0);
});
test("complete intake still waits for explicit confirmation", async () => {
  const { answer } = await import("../src/agent.mjs");
  const result = await answer(
    {
      text: "13-step full staircase rebuild",
      chat: { messages: [] },
      selected: [],
      settings: {},
      store: {},
    },
    {
      structured: async () => ({
        responseType: "quote",
        questions: [],
        summary: "13 steps, full rebuild",
        queries: [],
        urls: [],
      }),
      research: () => {
        throw Error("Must wait for confirmation");
      },
    },
  );
  assert.equal(result.stage, "ready");
  assert.equal(result.quote, null);
  await assert.rejects(
    () =>
      answer({
        text: "Generate",
        chat: { messages: [] },
        selected: [],
        settings: {},
        store: {},
        generateQuote: true,
      }),
    /Confirm project details/,
  );
});
test("confirmed generation runs research and returns a quote, not post-quote questions", async () => {
  const { answer } = await import("../src/agent.mjs");
  const { emptySettings } = await import("../src/quote.mjs");
  let collected = 0,
    calls = 0,
    reviewed = 0;
  const result = await answer(
    {
      text: "Generate quote",
      chat: {
        messages: [{ role: "assistant", text: "Ready", stage: "ready" }],
      },
      selected: [],
      settings: emptySettings,
      store: {},
      generateQuote: true,
    },
    {
      structured: async () =>
        ++calls === 1
          ? {
              responseType: "quote",
              queries: ["staircase build hours"],
              urls: [],
              questions: [],
              summary: "13 steps",
            }
          : {
              reply: "Draft",
              questions: [],
              quote: {
                title: "Staircase",
                location: "Burnaby",
                assumptions: ["13 steps"],
                labor: [],
                materials: [],
              },
            },
      research: async () => {
        collected++;
        return { sources: [], errors: [] };
      },
      decide: async () => {
        reviewed++;
        return { answers: {} };
      },
    },
  );
  assert.equal(result.stage, "quoted");
  assert.ok(result.quote);
  assert.equal(collected, 1);
  assert.equal(reviewed, 1);
  assert.equal(calls, 3, 'plan, writer and sense check');
});

test('material searches run even when general queries and URLs are empty',async()=>{
 const {answer}=await import('../src/agent.mjs');const {emptySettings}=await import('../src/quote.mjs');
 let calls=0,collected=0;
 await answer({text:'Price of MDF sheet',chat:{messages:[]},selected:[],settings:emptySettings},{structured:async()=>++calls===1?{responseType:'explanation',questions:[],summary:'MDF price',queries:[],urls:[],materials:[{item:'MDF sheet',query:'MDF CAD'}]}:{reply:'No verified price found.',questions:[],quote:null},research:async plan=>{collected++;assert.equal(plan.materials[0].item,'MDF sheet');return {sources:[],errors:[{error:'No supplier price found'}]};}});
 assert.equal(collected,1);
});

test('materials omitted by the first plan are looked up, saved through research, and matched in a bounded second pass',async()=>{
 const {answer}=await import('../src/agent.mjs');const {emptySettings}=await import('../src/quote.mjs');const {indexSource}=await import('../src/catalog.mjs');
 const source=indexSource({id:'new-glue',url:'https://supplier.ca/products/glue',title:'Wood glue 500 ml',text:'Exact CAD product record',fetchedAt:new Date().toISOString(),offers:[{name:'500 ml',productName:'Wood glue',price:12.95,currency:'CAD',url:'https://supplier.ca/products/glue?variant=500',availability:'InStock'}]});
 const material={item:'Wood glue 500 ml',quantity:1,unit:'bottle',unitPrice:null,currency:'unknown',sourceId:null,excerpt:null};
 const draft={title:'Wall',location:'Vancouver',assumptions:[],labor:[],materials:[material]};let calls=0,lookups=0;
 const result=await answer({text:'Generate',generateQuote:true,chat:{messages:[{role:'assistant',stage:'ready',summary:'Wall'}]},selected:[],settings:emptySettings,store:{findMaterialSources:()=>[]}},{
  structured:async()=>++calls===1?{responseType:'quote',summary:'Wall',questions:[],queries:[],urls:[],materials:[{item:'MDF sheet',query:'MDF CAD'}]}:{reply:'Draft',questions:[],quote:calls===2?draft:{...draft,materials:[{...material,offerId:source.offers[0].id,matchStatus:'matched',sourceId:source.id}]}},
  research:async plan=>{lookups++;if(lookups===2)assert.equal(plan.materials[0].item,material.item);return {sources:lookups===2?[source]:[],errors:[]};},
  decide:async()=>({answers:{needsReview:true}}),
 });
 assert.equal(lookups,2);assert.equal(calls,4);assert.equal(result.quote.materials[0].unitPrice,12.95);assert.equal(result.quote.materials[0].priceScope,'online');
});

test('a writer can leave labour calibration absent without failing quote generation',async()=>{
 const {calculateQuote,rawDraft}=await import('../src/quote.mjs');
 const {applyCalibration}=await import('../src/history.mjs');
 const response={reply:'Your storage estimate.',questions:[],quote:{title:'Painted storage',location:'Langley',assumptions:[],materials:[],labor:[{task:'Build boxes',hoursLow:4,hoursHigh:6,basis:'AI estimate',sourceId:null,excerpt:null,calibrationBase:null}]}};
 const parsed=responseSchema('quote').parse(response);
 const calibrated=applyCalibration(parsed.quote,{hoursFactor:null,taskFactors:{}});
 const quote=calculateQuote(calibrated,[]);
 assert.equal(quote.totals.hoursLow,4);assert.equal(quote.totals.hoursHigh,6);
 assert.equal(calculateQuote(rawDraft(quote),[],quote.settings).totals.hoursLow,4);
 for(const base of [undefined,{low:4,high:6}])assert.ok(responseSchema('quote').safeParse({...response,quote:{...response.quote,labor:[{...response.quote.labor[0],calibrationBase:base}]}}).success);
 assert.equal(responseSchema('quote').safeParse({...response,quote:{...response.quote,labor:[{...response.quote.labor[0],calibrationBase:{low:-1,high:6}}]}}).success,false);
});

test('model replies with trailing text or an over-long sentence still parse instead of failing the estimate',async()=>{
 const {parseModelJson,parseLenient}=await import('../src/agent.mjs');
 const {z}=await import('zod');
 assert.deepEqual(parseModelJson('```json\n{"a":1,"b":"x } y"}\n```'),{a:1,"b":"x } y"});
 assert.deepEqual(parseModelJson('{"a":{"b":[1,2]},"c":"\\"}"}\nI hope this helps!'),{a:{b:[1,2]},c:'"}'});
 assert.throws(()=>parseModelJson('no json here'));
 const schema=z.object({hours:z.object({basis:z.string().max(40)}).strict().nullable(),n:z.number()});
 const fixed=parseLenient(schema,{hours:{basis:'Counted from the diagram: five pull-outs in three sections, with slides and fronts.',extra:1},n:2});
 assert.ok(fixed.hours.basis.length<=40);assert.match(fixed.hours.basis,/…$/);
 assert.throws(()=>parseLenient(schema,{hours:null,n:'x'}));
});
