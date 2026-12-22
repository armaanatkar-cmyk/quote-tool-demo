// Sample Lumber price list: the first place every sheet-goods material is looked up.
// The list is a dated PDF, not a live web page, so its prices are valid for PRICE_LIST_MAX_AGE_DAYS
// (not 24 hours) and are always labelled with the list date.
import { indexSource } from "./catalog.mjs";
import { sampleLumber } from "./price-list-data.mjs";
import { PRICE_LIST_MAX_AGE, sourceFresh } from "./freshness.mjs";
export { PRICE_LIST_MAX_AGE, PRICE_LIST_MAX_AGE_DAYS, isPriceList, maxAgeOf, sourceFresh, staleReason } from "./freshness.mjs";
export const SAMPLE_HOST = "example.com";

const FRACTION = (text) => { const m = String(text).match(/^(?:(\d+)-)?(\d+)\/(\d+)$/); return m ? Number(m[1] ?? 0) + Number(m[2]) / Number(m[3]) : null; };

// Thickness in inches from "3mm", "5.2mm", "3/4\"", "1-1/8\"", "1\"" (the first thickness written in the text).
export function thicknessOf(text) {
  const s = String(text).toLowerCase().replace(/[″”]/g, '"');
  const found = [];
  const add = (re, toInches) => { for (const m of s.matchAll(re)) { const v = toInches(m); if (v > 0 && v <= 3) found.push({ at: m.index, v }); } };
  add(/(?<![\d/.-])(\d+-\d+\/\d+|\d+\/\d+)\s*(?:"|in\b|inch\b|inches\b)?/g, (m) => FRACTION(m[1]));
  add(/(?<![\d.])(\d+(?:\.\d+)?)\s*mm\b/g, (m) => Number(m[1]) / 25.4);
  add(/(?<![\d./-])(\d*\.\d+)\s*(?:"|in\b|inch\b|inches\b)/g, (m) => Number(m[1]));
  add(/(?<![\d./-])(\d+)\s*(?:"|in\b|inch\b|inches\b)/g, (m) => Number(m[1]));
  return found.sort((a, b) => a.at - b.at)[0]?.v ?? null;
}

// Sheet size in inches, smallest side first, from "4x8", "4 x 8 ft", "48 x 96", "5'x10'", '61"x 97"'.
export function sizeOf(text) {
  const s = String(text).toLowerCase().replace(/[′']/g, " ft ").replace(/[″"]/g, " in ");
  const m = s.match(/(?<![\d/.])(\d+(?:\.\d+)?)\s*(ft|feet|foot|in|inches|inch)?\s*[x×]\s*(\d+(?:\.\d+)?)\s*(ft|feet|foot|in|inches|inch)?(?![\d/])/);
  if (!m) return null;
  const a = Number(m[1]), b = Number(m[3]);
  const feet = (unit, n, other) => unit ? /^(?:ft|feet|foot)$/.test(unit) : n <= 12 && other <= 12;
  const both = m[2] ?? m[4];
  const toIn = (n, unit, other) => n * (feet(unit ?? both, n, other) ? 12 : 1);
  return [toIn(a, m[2], b), toIn(b, m[4], a)].sort((x, y) => x - y);
}

// Specialty boards only match when the request asks for that kind (a plain "fir plywood" must not become fire-rated or siding).
const NEEDS = {
  "siding-plain": "siding", "siding-groove": "siding", "osb-textured": "siding|textured", donnacona: "donnacona|siding",
  paneling: "panel+ing|paneling", "panelling-mdf": "panel+ing|paneling|grooved", plyron: "plyron", hexa: "hexa", primed: "primed",
  "fire-rated": "fire", "pressure-treated": "pressure|treated|cca|mca", "marine-bs1088": "marine|hydrotek|bs ?1088", "marine-ab": "marine",
  hdo: "hdo|overlay|concrete", mdo1: "mdo|overlay", mdo2: "mdo|overlay", "overlay-4x10": "hdo|mdo|overlay", slatwall: "slatwall",
  "mdf-fr": "fire|f\\.?r\\.?", "mdf-superlite": "lite|light", "mdf-ultralite": "lite|light", "prefinished-birch": "pre-?finished|uv",
  baltic: "baltic|russian", hardboard: "hardboard|masonite|\\bhb\\b|fibrex|dry[- ]?erase|whiteboard",
};
const nice = (n) => (Math.round(n * 100) / 100).toString().replace(/\.0+$/, "");
const sizeText = ([w, h]) => {
  const [a, b] = [w, h].sort((x, y) => x - y);
  if (a % 12 === 0 && b % 12 === 0) return `${a / 12} x ${b / 12} ft`;
  return `${nice(a)} x ${nice(b)} in`;
};

// One offer per priced row. The name carries everything the normal match rules read:
// material word (plywood / MDF), thickness and sheet size.
function buildOffers(list = sampleLumber) {
  const offers = [];
  for (const section of list.sections) {
    for (const [desc, price, opts = {}] of section.rows) {
      const size = opts.size ?? section.size;
      const stated = opts.stated ?? section.sizeStated;
      const sizeAssumed = !stated;
      offers.push({
        name: `${section.label}, ${desc}, ${sizeText(size)} sheet`,
        productName: `${list.supplier}: ${section.label}`,
        price: price ?? 0, // O/S rows have no price: they can never be chosen
        currency: list.currency,
        url: list.url,
        sku: `SAMPLE-${section.id}-${offers.length + 1}`,
        availability: price == null ? "OutOfStock" : "InStock",
        purchaseUnit: "sheet",
        // Kept for matching and for explaining the price to the reader.
        listPrice: price,
        sizeIn: [...size].sort((a, b) => a - b),
        sizeAssumed,
        thicknessIn: thicknessOf(desc),
        section: section.id,
        tags: `${section.label} ${section.tags} ${desc}`.toLowerCase(),
        note: opts.note ?? null,
        needs: NEEDS[section.id] ?? null,
      });
    }
  }
  return offers;
}

const longDate = (iso) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-CA", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" });
export const priceListLabel = (source) => `${source.supplierName} price list, ${longDate(source.priceList.date)}`;

let cache = null;
// The price list as a normal supplier "source", so quotes, evidence and exports treat it like any other store.
export function priceListSource(list = sampleLumber) {
  if (cache && list === sampleLumber) return cache;
  const offers = buildOffers(list);
  const fetchedAt = `${list.date}T12:00:00.000Z`;
  const summary = `${list.supplier} price list dated ${longDate(list.date)}. ${list.address}. ${list.phone}. ${list.email}. ${offers.length} sheet products, CAD per sheet.`;
  const source = indexSource({
    id: `${list.id}-${list.date}`,
    url: list.url,
    title: `${list.supplier} price list - ${longDate(list.date)}`,
    text: summary,
    content: summary,
    fetchedAt,
    collector: "price-list",
    supplierName: `${list.supplier} (${list.region})`,
    priceScope: "price list",
    storeId: null,
    region: `${list.region}; price list dated ${longDate(list.date)}`,
    preferred: true,
    offers,
    priceList: { date: list.date, supplier: list.supplier, phone: list.phone, address: list.address, maxAgeMs: PRICE_LIST_MAX_AGE },
  });
  if (list === sampleLumber) cache = source;
  return source;
}

// ---- Matching a requested material to Sample Lumber's offers ----
const SPECIES = ["birch", "baltic", "maple", "walnut", "cherry", "ash", "alder", "mahogany", "sapele", "hickory", "pine", "wenge", "okoume", "meranti", "fir"];
// Woods and boards Sample Lumber does not list: asking for these must never match a different product.
const NOT_CARRIED = /\b(?:poplar|teak|bamboo|cedar|spruce|basswood|beech|rosewood|zebrawood|ipe|acacia|cypress|redwood|plexiglass|acrylic|aluminum|aluminium)\b/;
const ALIASES = [
  [/\bbaltic\b/, "baltic"], [/\bred\s+oak\b/, "red oak"], [/\bwhite\s+oak\b/, "white oak"],
  [/\b(?:doug(?:las)?[\s-]*)?fir\b/, "fir"], [/\bmdf\b|medium[\s-]density/, "mdf"], [/\bhdf\b|high[\s-]density/, "hdf"],
  [/\bhdo\b/, "hdo"], [/\bmdo\b/, "mdo"], [/\bosb\b|oriented strand/, "osb"], [/\bmelamine\b/, "melamine"],
  [/\bhardboard\b|\bmasonite\b/, "hardboard"], [/\bmarine\b/, "marine"], [/pressure[\s-]*treated/, "pressure treated"],
  [/fire[\s-]*(?:rated|retardant)/, "fire rated"], [/\bslat\s?wall\b/, "slatwall"], [/\bpre[\s-]?finished\b|\buv\b/, "prefinished"],
  [/\bcdx\b|\bccx\b|\bsheathing\b/, "sheathing"], [/particle\s?board|chipboard/, "particleboard"],
  [/\bsiding\b/, "siding"], [/\bhexa/, "hexa"], [/\bplyron\b/, "plyron"], [/\bprimed\b/, "primed"], [/\boverlay\b/, "overlay"],
  [/hydrotek|tropical[\s-]*ply/, "hydrotek"], [/bs[\s-]?1088/, "bs1088"], [/\bpan+elling\b|\bpaneling\b/, "paneling"],
];
const GENERIC_WORDS = new Set(["plywood", "ply", "sheet", "sheets", "panel", "panels", "board", "boards", "of", "the", "a", "an", "for", "and", "in", "inch", "inches", "ft", "feet", "foot", "x", "mm", "to", "with", "grade", "quality", "cabinet", "good", "one", "side", "sided", "face", "price", "cad", "canada", "supplier", "veneer", "veneered", "sanded", "hardwood", "softwood", "premium", "interior", "exterior", "pre", "finished"]);

const SHEET_WORDS = /\bply(?:wood)?\b|\bmdf\b|\bhdf\b|\bosb\b|\bhdo\b|\bmdo\b|melamine|hardboard|masonite|veneer|slatwall|\bsheets?\b|\bpanels?\b|particle\s?board|fibreboard|fiberboard/i;
function parseRequest(item) {
  const text = String(item ?? "").toLowerCase().replace(/[″”]/g, '"').replace(/[′’]/g, "'");
  const thickness = thicknessOf(text.replace(/\d+(?:\.\d+)?\s*(?:ft|feet|in|'|")?\s*[x×]\s*\d+(?:\.\d+)?\s*(?:ft|feet|in|'|")?/g, " "));
  const size = sizeOf(text);
  const required = new Set();
  for (const [re, tag] of ALIASES) if (re.test(text)) required.add(tag);
  if (required.has("osb")) required.delete("sheathing"); // "OSB sheathing" is just OSB
  if (/\boak\b/.test(text) && !required.has("red oak") && !required.has("white oak")) required.add("oak");
  for (const name of SPECIES) if (name !== "fir" && name !== "baltic" && new RegExp(`\\b${name}\\b`).test(text)) required.add(name);
  const plywood = /\bply(?:wood)?\b/.test(text);
  const grades = [...new Set(text.replace(/[^a-z0-9/]+/g, " ").split(" ").filter((t) => t.length > 1 && !GENERIC_WORDS.has(t) && !/^\d/.test(t) && !required.has(t) && !SPECIES.includes(t)))];
  return { text, thickness, size, required: [...required], plywood, grades, unsupported: NOT_CARRIED.test(text) };
}

const hasTag = (offer, tag) => new RegExp(`(?:^|[^a-z0-9])${tag.replace(/\s+/g, "[\\s-]+")}(?![a-z0-9])`).test(offer.tags);
const THICKNESS_TOLERANCE = 0.05;
const sameSize = (a, b) => a.every((n, i) => Math.abs(n - b[i]) <= 0.75);

// Which Sample Lumber offers fit a requested material, best first. `confident` means one clear winner;
// `generic` means the request named no kind of material (just "plywood"), so nothing is chosen for it.
export function matchPriceList(item, { source = priceListSource(), price = null } = {}) {
  const req = parseRequest(item);
  const empty = { best: null, candidates: [], confident: false, generic: false, outOfStock: [], request: req };
  if (!source?.offers?.length || req.unsupported) return empty;
  const kinds = req.required;
  const sheetWord = SHEET_WORDS.test(req.text);
  // Only sheet goods: "oak tread" or "birch dowel" are not on this list.
  if (!sheetWord) return empty;
  const generic = !kinds.length;
  const inStock = [], outOfStock = [];
  for (const offer of source.offers) {
    if (!kinds.every((k) => hasTag(offer, k))) continue;
    if (req.plywood && !/\bply(?:wood)?\b/.test(offer.tags)) continue;
    if (offer.needs && !new RegExp(offer.needs).test(req.text)) continue;
    if (req.thickness !== null && (offer.thicknessIn === null || Math.abs(offer.thicknessIn - req.thickness) > THICKNESS_TOLERANCE)) continue;
    if (req.size && !sameSize(req.size, offer.sizeIn)) continue;
    // Narrow strips are not sheets: only match them when asked for by size.
    if (!req.size && offer.sizeIn[0] < 24) continue;
    (offer.availability === "OutOfStock" ? outOfStock : inStock).push(offer);
  }
  // With no size asked for, a standard 4 x 8 sheet is what a cabinet job means: do not offer 5 x 10 or strips beside it.
  const standard = inStock.filter((o) => sameSize([48, 96], o.sizeIn));
  const pool = !req.size && standard.length ? standard : inStock;
  const scored = pool.map((offer) => {
    let score = 0;
    if (req.thickness !== null) { const d = Math.abs(offer.thicknessIn - req.thickness); score += d < 0.012 ? 3 : d < 0.03 ? 2 : 1; }
    if (req.size) score += 2; else if (sameSize([48, 96], offer.sizeIn)) score += 0.5;
    for (const g of req.grades) if (new RegExp(`(?:^|[^a-z0-9])${g.replace(/[^a-z0-9/]/g, "")}(?![a-z0-9])`).test(offer.tags)) score += 1.5;
    if (/\bshop\b/.test(offer.tags) && !/\bshop\b/.test(req.text)) score -= 1;
    if (offer.sizeAssumed) score -= 0.1;
    return { offer, score };
  }).sort((a, b) => b.score - a.score || a.offer.price - b.offer.price);
  if (!scored.length) return { ...empty, outOfStock, generic };
  const top = scored[0].score;
  const tied = scored.filter((c) => c.score >= top - 0.75);
  const prices = new Set(tied.map((c) => c.offer.price));
  const confident = tied.length === 1 || prices.size === 1;
  // Several equally good grades: take the one closest to the price already in the draft, otherwise the middle one (the cheaper of two). The quote flags the choice so the grade gets confirmed.
  let best = tied[0];
  if (tied.length > 1 && prices.size > 1) {
    const byPrice = [...tied].sort((a, b) => a.offer.price - b.offer.price);
    best = price > 0 ? byPrice.reduce((p, c) => (Math.abs(c.offer.price - price) < Math.abs(p.offer.price - price) ? c : p)) : byPrice[Math.floor((byPrice.length - 1) / 2)];
  }
  return { best: best.offer, candidates: scored.map((c) => c.offer), tied: tied.map((c) => c.offer), confident, generic, outOfStock, request: req };
}

// Does Sample Lumber carry this at all (so other stores need not be searched)?
export const carriedByPriceList = (item, source) => {
  const m = matchPriceList(item, { source });
  return Boolean(m.best) && !m.generic;
};

// ---- Putting Sample Lumber first in a draft quote ----
const SHEET_ROW = SHEET_WORDS;
const SHEET_UNIT = /^(?:sheets?|panels?|boards?|each|ea|pcs?|pieces?|units?)$/i;
const SQFT_UNIT = /^(?:sq\.?\s?ft|sqft|ft2|ft²|square\s+f(?:ee|oo)t)$/i;
const FINISHES = /\b(?:glue|screw|nail|hinge|slide|paint|stain|varnish|primer|oil|lacquer|edge\s?band|tape|caulk|filler|sandpaper|blade|bit|handle|knob|pull|bracket|shelf pin|adhesive)\b/i;

// Re-point every sheet-goods row at the Sample Lumber offer for it, so Sample Lumber's price list wins over any other store.
// Prices you typed or the app learned from you are never touched. Returns the new rows and plain notes.
export function preferPriceList(materials, source = priceListSource(), { sourceOk = sourceFresh(source), protectedItems = new Set() } = {}) {
  const notes = [];
  if (!sourceOk || !source?.offers?.length) return { materials, notes };
  const next = materials.map((row) => {
    if (!row?.item || row.matchStatus === "alternative" || protectedItems.has(String(row.item).toLowerCase())) return row;
    if (!SHEET_ROW.test(row.item) || FINISHES.test(row.item)) return row;
    const unit = String(row.unit ?? "").trim();
    const sqft = SQFT_UNIT.test(unit);
    if (!SHEET_UNIT.test(unit) && !sqft) return row;
    const match = matchPriceList(row.item, { source, price: row.unitPrice ?? null });
    if (!match.best || match.generic) {
      if (match.outOfStock.length && !match.best) notes.push({ item: row.item, kind: "out-of-stock", text: `${row.item}: Sample Lumber lists this as out of stock (${match.outOfStock[0].name}); priced from another store.` });
      return row;
    }
    const offer = match.best;
    let quantity = row.quantity, basis = row.quantityBasis;
    if (sqft && quantity > 0) {
      const sheetFeet = (offer.sizeIn[0] * offer.sizeIn[1]) / 144;
      quantity = Math.ceil(quantity / sheetFeet);
      basis = `${row.quantityBasis ? row.quantityBasis + "; " : ""}${row.quantity} sq ft at ${nice(sheetFeet)} sq ft per Sample Lumber sheet`;
    }
    if (offer.sizeAssumed) notes.push({ item: row.item, kind: "size", text: `${row.item}: Sample Lumber' list does not print the sheet size; priced as a ${sizeText(offer.sizeIn)} sheet. Confirm size with the store.` });
    if (!match.confident) notes.push({ item: row.item, kind: "grade", text: `${row.item}: Sample Lumber lists ${match.tied.length} grades that fit; priced as ${offer.name}. Confirm the grade.` });
    if (offer.note) notes.push({ item: row.item, kind: "note", text: `${row.item}: ${offer.note}` });
    return {
      ...row,
      sourceId: source.id,
      offerId: offer.id,
      matchStatus: "matched",
      currency: "CAD",
      unit: sqft ? "sheets" : row.unit,
      quantity,
      ...(basis !== undefined ? { quantityBasis: basis } : {}),
    };
  });
  return { materials: next, notes };
}

// What Settings shows: who is checked first, the list date, and whether it is still within its validity window.
export function priceListSummary(source = priceListSource()) {
  return { supplier: source.priceList.supplier, region: sampleLumber.region, date: source.priceList.date, products: source.offers.length, fresh: sourceFresh(source), validDays: PRICE_LIST_MAX_AGE / 86400000, url: source.url };
}

// Sample Lumber matches for a material, in the same shape as saved-database lookups (they come first in lookups too).
export function priceListCandidates(item, source = priceListSource()) {
  if (!sourceFresh(source)) return [];
  const m = matchPriceList(item, { source });
  if (m.generic && !m.candidates.length) return [];
  return m.candidates.slice(0, 10).map((o) => ({
    sourceId: source.id, offerId: o.id, name: o.productName, variant: o.name, price: o.price, currency: "CAD", url: o.url, sku: o.sku,
    supplier: source.supplierName, checkedAt: source.fetchedAt, stale: false, priceScope: source.priceScope, availability: o.availability,
    priceList: source.priceList.date, score: 1, specificationCheck: m.generic ? "needs_review" : "compatible", specificationIssue: m.generic ? "Name the kind of material (species or board type) to confirm a match." : null,
  }));
}
