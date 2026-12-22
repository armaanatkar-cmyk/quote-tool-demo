import { test } from "node:test";
import assert from "node:assert/strict";
import {
  sourceUsage,
  readableExcerpt,
  plainExplanation,
  materialPriceNote,
} from "../public/quote-notes.js";
const quote = {
  settings: {
    hourlyRate: null,
    overheadPerHour: null,
    wastePercent: null,
    marginPercent: null,
  },
  labor: [{ task: "Fit treads", sourceId: "labor" }],
  materials: [
    {
      item: "Tread",
      sourceId: "product",
      unitPrice: null,
      quantity: null,
      stale: false,
    },
  ],
  assumptions: ["13 steps; no railing work"],
};
test("source cards link exact quote rows; background pages never imply price support", () => {
  assert.equal(sourceUsage({ id: "product" }, quote).materials.length, 1);
  assert.equal(sourceUsage({ id: "labor" }, quote).labor.length, 1);
  assert.equal(sourceUsage({ id: "other" }, quote).used, false);
});
test("supplier JSON is not rendered as a readable excerpt; original plain evidence stays readable", () => {
  assert.equal(readableExcerpt('{"priceCurrency":"CAD","price":249.99}'), null);
  assert.equal(
    readableExcerpt("This wall took  12 hours."),
    "This wall took 12 hours.",
  );
});

test("plain explanations keep uncertainty, dimensions and units", () => {
  assert.equal(plainExplanation("Provisional: validate 12 × 8 ft prior to procurement."), "estimated: check 12 × 8 ft before buying materials.");
  assert.equal(plainExplanation("Thickness is not yet confirmed: 1/2 in or 3/4 in."), "Thickness is not confirmed: 1/2 in or 3/4 in.");
});
test("material price wording keeps entered, estimated, stale and supplier prices distinct", () => {
  assert.match(materialPriceNote({priceOrigin:'user',unitPrice:12}), /You entered.*not been checked/);
  assert.match(materialPriceNote({unitPrice:null,allowance:{low:10,high:20}}), /AI estimated/);
  assert.match(materialPriceNote({unitPrice:12,stale:true}), /over a day old/);
  assert.match(materialPriceNote({unitPrice:12}), /found at a supplier/);
  assert.equal(materialPriceNote({unitPrice:null}), 'No confirmed price yet.');
});
