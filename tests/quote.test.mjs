import { test } from "node:test";
import assert from "node:assert/strict";
import { calculateQuote, emptySettings } from "../src/quote.mjs";
import { indexSource } from "../src/catalog.mjs";
const boardOffer = { name: "Board", price: 10.15, currency: "CAD", url: "https://example.com/products/board" };
// A saved page with no structured supplier offer: its numbers are only planning figures.
const pageSources = [
  {
    id: "s1",
    text: "The CAD price is $10.15 per board. This wall took 20 worker hours.",
    fetchedAt: new Date().toISOString(),
  },
];
const sources = [indexSource({ ...pageSources[0], url: boardOffer.url, title: "Board", offers: [boardOffer] })];
const draft = {
  title: "Wall",
  location: "Burnaby",
  assumptions: [],
  labor: [
    {
      task: "Install",
      hoursLow: 10,
      hoursHigh: 20,
      basis: "Comparison",
      sourceId: "s1",
      excerpt: "This wall took 20 worker hours.",
    },
  ],
  materials: [
    {
      item: "Board",
      quantity: 3,
      unit: "board",
      unitPrice: 10.15,
      currency: "CAD",
      sourceId: "s1",
      excerpt: "The CAD price is $10.15 per board.",
      offerId: sources[0].offers[0].id,
      matchStatus: "matched",
    },
  ],
};
const pageDraft = { ...draft, materials: [{ ...draft.materials[0], offerId: null }] };
test("unknown rates stay unknown, never produce a customer price", () => {
  const q = calculateQuote(draft, sources);
  assert.equal(q.totals.knownMaterials, 30.45);
  assert.equal(q.totals.priceLow, null);
  assert.equal(q.totals.laborLow, null);
  assert.deepEqual(q.settings, emptySettings);
});
test("line totals and margin use deterministic arithmetic", () => {
  const q = calculateQuote(draft, sources, {
    hourlyRate: 80,
    overheadPerHour: 10,
    wastePercent: 10,
    marginPercent: 20,
  });
  assert.equal(q.totals.waste, 3.05);
  assert.equal(q.totals.priceLow, 1166.88);
  assert.equal(q.totals.priceHigh, 2291.88);
});
test("invented sources and prices cannot become verified costs", () => {
  const q = calculateQuote(
    { ...pageDraft, materials: [{ ...pageDraft.materials[0], unitPrice: 90 }] },
    pageSources,
  );
  assert.equal(q.materials[0].unitPrice, null);
  assert.equal(q.totals.materialsComplete, false);
});
test("stale evidence blocks complete pricing", () => {
  const q = calculateQuote(draft, [{ ...sources[0], fetchedAt: "2020-01-01" }]);
  assert.equal(q.materials[0].stale, true);
  assert.equal(q.totals.materialsComplete, false);
});
test("unsupported hours are clearly marked and ranges validated", () => {
  const q = calculateQuote(draft, []);
  assert.equal(q.labor[0].evidenceStatus, "provisional estimate");
  assert.throws(() =>
    calculateQuote(
      { ...draft, labor: [{ ...draft.labor[0], hoursLow: 30 }] },
      sources,
    ),
  );
});
test("negative quantities and invalid margins rejected", () => {
  assert.throws(() =>
    calculateQuote(
      { ...draft, materials: [{ ...draft.materials[0], quantity: -1 }] },
      sources,
    ),
  );
  assert.throws(() =>
    calculateQuote(draft, sources, { ...emptySettings, marginPercent: 100 }),
  );
});
test("currency must be evident, product links survive rejected price excerpts", () => {
  const q = calculateQuote(pageDraft, [
    { ...pageSources[0], text: pageSources[0].text.replace("CAD ", "") },
  ]);
  assert.equal(q.materials[0].unitPrice, null);
  assert.equal(q.materials[0].sourceId, "s1");
});
test("unknown quantities stay unknown and purchase boxes round up", () => {
  const q = calculateQuote(
    {
      ...draft,
      materials: [{ ...draft.materials[0], unit: "box", quantity: 5.79 }],
    },
    sources,
  );
  assert.equal(q.materials[0].quantity, 6);
  assert.equal(q.materials[0].lineTotal, 60.9);
  const missing = calculateQuote(
    { ...draft, materials: [{ ...draft.materials[0], quantity: null }] },
    sources,
  );
  assert.equal(missing.materials[0].quantity, null);
  assert.equal(missing.totals.materialsComplete, false);
});
test("dimension numbers cannot masquerade as prices", () => {
  const s = [{ ...pageSources[0], text: "CAD board measures 10.15 inches long." }];
  const q = calculateQuote(
    { ...pageDraft, materials: [{ ...pageDraft.materials[0], excerpt: s[0].text }] },
    s,
  );
  assert.equal(q.materials[0].unitPrice, null);
});
test("labor totals sum the rounded line amounts shown in the table", () => {
  const q = calculateQuote(
    {
      ...draft,
      labor: [
        { ...draft.labor[0], hoursLow: 0.33, hoursHigh: 0.33 },
        { ...draft.labor[0], hoursLow: 0.33, hoursHigh: 0.33 },
      ],
    },
    sources,
    {
      hourlyRate: 10.01,
      overheadPerHour: null,
      wastePercent: null,
      marginPercent: null,
    },
  );
  assert.equal(q.totals.laborLow, 6.6);
  assert.equal(q.totals.laborLow, q.labor[0].costLow + q.labor[1].costLow);
});
test("calendar days alone cannot be cited as measured worker-hours", () => {
  const s = [
    {
      ...sources[0],
      text: "The wall took 3 days including drying and waiting.",
    },
  ];
  const q = calculateQuote(
    { ...draft, labor: [{ ...draft.labor[0], excerpt: s[0].text }] },
    s,
  );
  assert.equal(q.labor[0].sourceId, null);
  assert.equal(q.labor[0].evidenceStatus, "provisional estimate");
});

test('planning allowances produce a separate budget without fabricating verified costs', () => {
  const input = {...draft, planningHourlyRate:{low:50,high:90,basis:'AI provisional direct labor allowance; verify locally.'}, materials:[{...draft.materials[0],quantity:3.2,unit:'board',unitPrice:null,sourceId:null,excerpt:null,allowance:{low:20,high:40,basis:'AI rough board allowance with uncertain grade; CAD per board.'}}]};
  const q=calculateQuote(input,[],{...emptySettings,weeklyMinimum:null});
  assert.equal(q.materials[0].quantity,4);
  assert.equal(q.materials[0].unitPrice,null);
  assert.equal(q.materials[0].lineTotal,null);
  assert.equal(q.totals.priceLow,null);
  assert.equal(q.totals.knownMaterials,0);
  assert.equal(q.budget.low,580);
  assert.equal(q.budget.high,1960);
  assert.equal(q.budget.estimatedMaterials,1);
  assert.ok(q.budget.exclusions.includes('company overhead'));
  assert.equal(q.settings.hourlyRate,null);
  const unknown=calculateQuote({...input, materials:[{...input.materials[0],quantity:null}]},[]);
  assert.equal(unknown.budget.low,null);
  const reversed={...input,planningHourlyRate:{...input.planningHourlyRate,low:100,high:50}};
  assert.throws(()=>calculateQuote(reversed,[]));
});
test('verified price wins over allowance and unsupported alternatives never add to budgets', () => {
  const allowance={low:1,high:2,basis:'Illustrative CAD allowance per purchase unit.'};
  const settings={hourlyRate:80,overheadPerHour:0,wastePercent:0,marginPercent:0};
  const q=calculateQuote({...draft,materials:[{...draft.materials[0],allowance}]},sources,settings);
  assert.equal(q.materials[0].allowance,null);
  assert.equal(q.budget.estimatedMaterials,0);
  assert.equal(q.totals.priceLow,830.45);
  const alternative={...draft.materials[0],offerId:null,matchStatus:'alternative',sourceId:null,unitPrice:null,allowance};
  const mixed=calculateQuote({...draft,materials:[draft.materials[0],alternative]},sources,settings);
  assert.equal(mixed.materials[1].allowance,null);
  assert.equal(mixed.budget.materialsLow,30.45);
});

test("an unapproved alternative suggestion does not block the complete customer price", async () => {
  const { calculateQuote } = await import("../src/quote.mjs");
  const src = indexSource({ id: "s", url: "https://example.com/products/glue", title: "Wood glue 500 mL", text: "Wood glue 500 mL CAD $12.00", fetchedAt: new Date().toISOString(), offers: [{ name: "Wood glue 500 mL", price: 12, currency: "CAD", url: "https://example.com/products/glue" }] });
  const q = calculateQuote({ title: "Shelf", location: "Vancouver", assumptions: [], labor: [{ task: "Build", hoursLow: 2, hoursHigh: 3, basis: "Estimate", sourceId: null, excerpt: null }],
    materials: [
      { item: "Wood glue 500 mL", quantity: 1, unit: "bottle", unitPrice: 12, currency: "CAD", sourceId: "s", excerpt: "Wood glue 500 mL CAD $12.00", offerId: src.offers[0].id, matchStatus: "matched" },
      { item: "Prefinished panel", quantity: 2, unit: "sheet", unitPrice: null, currency: "CAD", sourceId: null, excerpt: null, matchStatus: "alternative" },
    ] }, [src], { hourlyRate: 80, overheadPerHour: 10, wastePercent: 10, marginPercent: 20 });
  assert.equal(q.totals.materialsComplete, true);
  assert.ok(q.totals.priceLow > 0);
});

test('an allowance that is really the whole line total is read per unit from the model note', async () => {
  const { perUnitAllowance } = await import('../src/quote.mjs');
  const wrong = { low: 1800, high: 2800, basis: 'Rough white oak in 5/4 stock at about $10 to $16 CAD per board foot, roughly 160 to 180 board feet.' };
  assert.deepEqual(perUnitAllowance(wrong), { low: 10, high: 16, basis: wrong.basis + ' (Price per unit taken from this note.)' });
  const fine = { low: 10, high: 16, basis: 'About $10 to $16 CAD per board foot.' };
  assert.equal(perUnitAllowance(fine), fine);
  const noNote = { low: 1800, high: 2800, basis: 'General estimating knowledge.' };
  assert.equal(perUnitAllowance(noNote), noNote);
  assert.equal(perUnitAllowance(null), null);
});
