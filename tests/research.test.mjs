import { test } from "node:test";
import assert from "node:assert/strict";
import { research as researchWithPriceList } from "../src/research.mjs";
// These tests cover the web-search pipeline, so Sample Lumber' price list (checked first) is switched off here.
const research = (plan, store, collector) => researchWithPriceList(plan, store, collector, { priceList: null });
test("research passes individual material searches and indexes exact offers before storage", async () => {
  let request;
  const source = {
    url: "https://example.com/products/oak",
    title: "Oak",
    text: "",
    fetchedAt: new Date().toISOString(),
    offers: [
      {
        name: "Oak",
        price: 10,
        currency: "CAD",
        url: "https://example.com/products/oak",
      },
    ],
  };
  const r = await research(
    {
      queries: ["project labor"],
      materials: [{ item: "Oak", query: "oak tread 36 inch Canada" }],
      urls: [],
    },
    { sources: () => [], saveSource: (s) => ({ ...s, id: "saved" }) },
    async (req) => {
      request = req;
      return { pages: [source], errors: [] };
    },
  );
  assert.deepEqual(request.materialQueries, ["oak tread 36 inch Canada"]);
  assert.equal(r.sources[0].catalogVersion, 2);
  assert.ok(r.sources[0].offers[0].id);
});
test("legacy cached pages are re-read; fresh indexed exact URLs are reused", async () => {
  const base = {
    id: "old",
    url: "https://example.com/products/oak",
    offers: [],
    fetchedAt: new Date().toISOString(),
  };
  let request;
  const run = (sources) =>
    research(
      { queries: [], urls: [base.url] },
      { sources: () => sources, saveSource: (s) => s },
      async (req) => {
        request = req;
        return { pages: [], errors: [] };
      },
    );
  await run([base]);
  assert.deepEqual(request.urls, [base.url]);
  const r = await run([{ ...base, catalogVersion: 2 }]);
  assert.deepEqual(request.urls, []);
  assert.equal(r.sources.length, 1);
});

test("every research batch shares one deadline for the whole quote", async () => {
  const deadlines = [];
  const collector = async (req) => { deadlines.push(req.deadlineAt); return { pages: [], errors: [] }; };
  collector.budgetMs = 150000;
  const before = Date.now();
  const materials = Array.from({ length: 9 }, (_, i) => ({ item: `Material ${i}` }));
  await research({ materials, queries: [], urls: [] }, { sources: () => [], saveSource: (s) => s }, collector);
  assert.equal(deadlines.length, 2);
  assert.equal(deadlines[0], deadlines[1]);
  assert.ok(deadlines[0] >= before + 150000 && deadlines[0] <= Date.now() + 150000);
});
