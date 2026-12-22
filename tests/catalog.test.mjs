import { test } from "node:test";
import assert from "node:assert/strict";
import { indexSource, productCatalog } from "../src/catalog.mjs";
import { calculateQuote } from "../src/quote.mjs";
const source = indexSource({
  id: "supplier",
  url: "https://example.com/products/oak",
  title: "Oak treads",
  text: "",
  fetchedAt: new Date().toISOString(),
  offers: [
    {
      name: "36 inch unfinished oak",
      productName: "Oak stair tread",
      sku: "OAK36",
      price: 27.14,
      currency: "CAD",
      url: "https://example.com/products/oak?variant=36",
      availability: "InStock",
      method: "product-jsonld",
    },
  ],
});
const row = {
  item: "Oak stair tread, 36 inch",
  quantity: 12,
  unit: "each",
  sourceId: "supplier",
  offerId: source.offers[0].id,
  matchStatus: "matched",
  unitPrice: 999,
  currency: "CAD",
  excerpt: null,
};
const draft = (r) => ({
  title: "Stairs",
  location: "Burnaby",
  assumptions: [],
  labor: [],
  materials: [r],
});
test("supplier offer controls the price even if the model copies it incorrectly", () => {
  const q = calculateQuote(draft(row), [source]);
  assert.equal(q.materials[0].unitPrice, 27.14);
  assert.equal(q.materials[0].lineTotal, 325.68);
  assert.equal(q.materials[0].sku, "OAK36");
  assert.match(q.materials[0].productUrl, /variant=36/);
});
test("invented offers, unconfirmed alternatives and species mismatches cannot enter totals", () => {
  for (const r of [
    { ...row, matchStatus: "alternative" },
    { ...row, item: "Maple stair tread" },
  ])
    assert.equal(
      calculateQuote(draft(r), [source]).materials[0].unitPrice,
      null,
    );
  // An invented ID never uses the model's number; the server may only resolve the exact supplier offer.
  const invented = calculateQuote(draft({ ...row, offerId: "invented" }), [source]).materials[0];
  assert.equal(invented.unitPrice, 27.14);
  assert.equal(invented.sku, "OAK36");
});
test("structured catalog cannot be bypassed with a copied page excerpt", () => {
  const s = { ...source, text: "The CAD price is $999.00 per tread." };
  const r = { ...row, offerId: null, excerpt: s.text };
  const m = calculateQuote(draft(r), [s]).materials[0];
  assert.notEqual(m.unitPrice, 999);
  assert.equal(m.priceMethod, "product-jsonld");
});
test("out-of-stock variants and mismatched pack units are excluded", () => {
  const s = indexSource({
    ...source,
    offers: [{ ...source.offers[0], availability: "OutOfStock" }],
  });
  assert.equal(
    calculateQuote(draft({ ...row, offerId: s.offers[0].id }), [s]).materials[0]
      .unitPrice,
    null,
  );
  const pack = indexSource({
    ...source,
    offers: [{ ...source.offers[0], packSize: 4 }],
  });
  assert.equal(
    calculateQuote(
      draft({ ...row, unit: "board", offerId: pack.offers[0].id }),
      [pack],
    ).materials[0].unitPrice,
    null,
  );
  assert.equal(
    calculateQuote(
      draft({ ...row, unit: "pack", offerId: pack.offers[0].id }),
      [pack],
    ).materials[0].unitPrice,
    27.14,
  );
});
test("freshness is required within 24 hours; invalid dates are never current", () => {
  for (const date of [
    "not-a-date",
    new Date(Date.now() - 25 * 3600000).toISOString(),
  ]) {
    const q = calculateQuote(draft(row), [{ ...source, fetchedAt: date }]);
    assert.equal(q.materials[0].stale, true);
    assert.equal(q.totals.materialsComplete, false);
  }
});
test("catalog preserves stable offer IDs and excludes unknown currency", () => {
  assert.equal(productCatalog([source])[0].offerId, source.offers[0].id);
  assert.equal(indexSource(source).offers[0].id, source.offers[0].id);
  assert.equal(
    productCatalog([
      { ...source, offers: [{ ...source.offers[0], currency: "USD" }] },
    ]).length,
    0,
  );
});
test("large variant lists cannot crowd out other materials; stale offers are not given to the model", () => {
  const many = indexSource({
    ...source,
    offers: Array.from({ length: 30 }, (_, i) => ({
      ...source.offers[0],
      name: "Variant " + i,
      url: "https://example.com/products/a?variant=" + i,
    })),
  });
  const other = indexSource({
    ...source,
    id: "hinges",
    offers: [{ ...source.offers[0], name: "Hinge", productName: "Hinge" }],
  });
  assert.equal(productCatalog([many, other])[1].sourceId, "hinges");
  assert.equal(
    productCatalog([{ ...source, fetchedAt: "2020-01-01" }]).length,
    0,
  );
});
test("a cheap craft-size panel or wrong thickness cannot price a full sheet", () => {
  const panel = indexSource({
    ...source,
    offers: [
      {
        ...source.offers[0],
        productName: '20" x 30" Baltic Birch Plywood',
        name: '3/4" (18mm)',
        price: 21.95,
      },
    ],
  });
  const r = {
    ...row,
    item: "Birch plywood 3/4 inch 4 ft x 8 ft",
    unit: "sheet",
    offerId: panel.offers[0].id,
  };
  assert.equal(calculateQuote(draft(r), [panel]).materials[0].unitPrice, null);
  const full = indexSource({
    ...source,
    offers: [
      {
        ...source.offers[0],
        productName: "Baltic Birch 4' x 8'",
        name: '1/4" (6mm)',
      },
    ],
  });
  assert.equal(
    calculateQuote(draft({ ...r, offerId: full.offers[0].id }), [full])
      .materials[0].unitPrice,
    null,
  );
  const correct = indexSource({
    ...source,
    offers: [
      {
        ...source.offers[0],
        productName: "Baltic Birch 4' x 8'",
        name: '3/4" (18mm)',
      },
    ],
  });
  assert.equal(
    calculateQuote(draft({ ...r, offerId: correct.offers[0].id }), [correct])
      .materials[0].unitPrice,
    27.14,
  );
});
test("oak subtype, special treatment and per-pair prices require explicit supplier support", () => {
  for (const r of [
    { ...row, item: "White oak tread" },
    { ...row, item: "Marine plywood", unit: "sheet" },
    { ...row, unit: "pair" },
  ])
    assert.equal(
      calculateQuote(draft(r), [source]).materials[0].unitPrice,
      null,
    );
});

test('sample products, different glue formulations, container sizes and pack quantities cannot price the requested item',()=>{
 for(const [item,name] of [['Oak stair tread','Oak stair tread sample'],['Titebond III wood glue 16 oz','Titebond II wood glue 16 oz'],['Titebond No Run No Drip 16 oz','Titebond II Dark Wood Glue 16 oz'],['Wood glue 1 L','Wood glue 500 ml'],['Wood screws 100-piece box','Wood screws 50-piece box']]){
  const s=indexSource({...source,offers:[{...source.offers[0],productName:name,name,packSize:/50-piece/.test(name)?50:null}]});
  assert.equal(calculateQuote(draft({...row,item,unit:'box',offerId:s.offers[0].id}),[s]).materials[0].unitPrice,null,item);
 }
});

const variants = (prices) => indexSource({
  id: "stain", url: "https://example.com/stain", title: "Oil Based Wood Stain", text: "", fetchedAt: new Date().toISOString(),
  offers: prices.map(([name, price]) => ({ name, productName: "Oil Based Wood Stain", price, currency: "CAD", url: "https://example.com/stain?v=" + name, availability: "InStock", method: "product-jsonld" })),
});
const stainRow = { item: "Oil based wood stain", quantity: 2, unit: "237 mL half pint", sourceId: null, offerId: null, matchStatus: "unconfirmed", unitPrice: null, currency: "CAD", excerpt: null };
test("a page ID placed in offerId is repaired when every matching variant has one price", () => {
  const s = variants([["Walnut / 237mL (half pint)", 27.99], ["Cherry / 237mL (half pint)", 27.99], ["Walnut / 946mL (quart)", 59.99]]);
  const m = calculateQuote(draft({ ...stainRow, matchStatus: "matched", offerId: "stain" }), [s]).materials[0];
  assert.equal(m.unitPrice, 27.99);
  assert.equal(m.lineTotal, 55.98);
});
test("ambiguous variant prices or a different container size are never picked automatically", () => {
  const mixed = variants([["Walnut / 237mL (half pint)", 27.99], ["Cherry / 237mL (half pint)", 31.99]]);
  assert.equal(calculateQuote(draft(stainRow), [mixed]).materials[0].unitPrice, null);
  const quartOnly = variants([["Walnut / 946mL (quart)", 59.99]]);
  assert.equal(calculateQuote(draft(stainRow), [quartOnly]).materials[0].unitPrice, null);
});
test("database products are auto-matched only when every key word of the material appears", () => {
  const nails = indexSource({ id: "n", url: "https://example.com/n", title: "DuraDrive 1-1/2 in 18 Gauge Galvanized Brad Nails - 5000/Pack", text: "", fetchedAt: new Date().toISOString(),
    offers: [{ name: "Default Title", productName: "DuraDrive 1-1/2 in 18 Gauge Galvanized Brad Nails - 5000/Pack", price: 7.59, currency: "CAD", url: "https://example.com/n", availability: "InStock", method: "product-jsonld" }] });
  const base = { quantity: 1, sourceId: null, offerId: null, matchStatus: "unconfirmed", unitPrice: null, currency: "CAD", excerpt: null };
  assert.equal(calculateQuote(draft({ ...base, item: "18 gauge brad nails, 1-1/2 in, 5,000 pack", unit: "5,000 pack" }), [nails]).materials[0].unitPrice, 7.59);
  assert.equal(calculateQuote(draft({ ...base, item: "16 gauge finish nails, 2 in", unit: "box" }), [nails]).materials[0].unitPrice, null);
  assert.equal(calculateQuote(draft({ ...base, item: "18 gauge brad nails, 1-1/2 in, 1,000 pack", unit: "1,000 pack" }), [nails]).materials[0].unitPrice, null);
});
import { markPreferred } from "../src/catalog.mjs";
test("a preferred store wins when two stores sell the same exact product at different prices", () => {
  const shop = (id, host, price) => indexSource({ id, url: `https://www.${host}/glue`, title: "Titebond III Ultimate Wood Glue 473 mL", text: "", fetchedAt: new Date().toISOString(),
    offers: [{ name: "Default", productName: "Titebond III Ultimate Wood Glue 473 mL", price, currency: "CAD", url: `https://www.${host}/glue`, availability: "InStock", method: "product-jsonld" }] });
  const sources = [shop("a", "cheap.ca", 14.99), shop("b", "local.ca", 16.49)];
  const glue = { item: "Titebond III Ultimate Wood Glue 473 mL", quantity: 1, unit: "bottle", sourceId: null, offerId: null, matchStatus: "unconfirmed", unitPrice: null, currency: "CAD", excerpt: null };
  assert.equal(calculateQuote(draft(glue), sources).materials[0].unitPrice, null, "two prices without a preference stay ambiguous");
  assert.equal(calculateQuote(draft(glue), markPreferred(sources, ["local.ca"])).materials[0].unitPrice, 16.49);
});

test("a bulk pack is refused when the job needs only a few pieces of it", async () => {
  const { resolveOffer } = await import("../src/catalog.mjs");
  const source = { offers: [{ id: "box20", name: "Box of 20", productName: "LePage PL Premium 3X Construction Adhesive 295 ml - Box of 20", price: 209.99, currency: "CAD", packSize: 20, purchaseUnit: "pack", availability: "InStock" }] };
  const row = { item: "LePage PL Premium 3X construction adhesive 295 ml", unit: "pack", offerId: "box20", matchStatus: "matched", quantity: 1 };
  const few = resolveOffer({ ...row, quantityBasis: "about 4 tubes for 96 sq ft of slats" }, source);
  assert.equal(few.accepted, false);
  assert.match(few.reason, /20-piece pack \(10\.50 each\); the job needs about 4/);
  assert.equal(resolveOffer({ ...row, quantityBasis: "16 tubes for the full wall" }, source).accepted, true);
});
