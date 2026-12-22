import { createHash } from "node:crypto";
import { sourceFresh, isPriceList } from "./freshness.mjs";
import { matchPriceList } from "./price-list.mjs";
export const offerId = (offer) =>
  createHash("sha256")
    .update(
      JSON.stringify([
        offer.url,
        offer.sku ?? "",
        offer.name,
        offer.price,
        offer.currency,
      ]),
    )
    .digest("hex")
    .slice(0, 20);
export function indexSource(source) {
  return {
    ...source,
    catalogVersion: 2,
    offers: (source.offers ?? []).map((offer) => ({
      ...offer,
      id: offerId(offer),
    })),
  };
}
export function productCatalog(sources,requestedItems=[]) {
  const buckets = sources
    .filter((s) => sourceFresh(s))
    .map((s) =>
      (s.offers ?? [])
        .filter((o) => o.id && o.currency === "CAD" && o.price > 0)
        .sort((a,b)=>isPriceList(s)?0:Number(requestedItems.some(item=>resolveOffer({item,unit:b.purchaseUnit??(b.packSize>1?'pack':'each'),offerId:b.id,matchStatus:'matched'},s).accepted))-Number(requestedItems.some(item=>resolveOffer({item,unit:a.purchaseUnit??(a.packSize>1?'pack':'each'),offerId:a.id,matchStatus:'matched'},s).accepted)))
        .map((o) => ({
          sourceId: s.id,
          offerId: o.id,
          product: o.productName ?? s.title,
          variant: o.name,
          price: o.price,
          currency: o.currency,
          url: o.url,
          sku: o.sku ?? null,
          availability: o.availability ?? "unknown",
          packSize: o.packSize ?? null,
          pricePerPiece: o.packSize > 1 ? Math.round((o.price / o.packSize) * 100) / 100 : null,
          purchaseUnit: o.purchaseUnit ?? null,
          supplier: s.supplierName ?? new URL(s.url).hostname,
          checkedAt: s.fetchedAt,
          priceScope: s.priceScope ?? "online",
          region: s.region ?? "Canada online; Vancouver store price and availability unconfirmed",
          preferred: Boolean(s.preferred),
          priceList: isPriceList(s) ? s.priceList.date : null,
        })),
    );
  // The store price list (Sample Lumber) comes first, then your preferred stores.
  buckets.sort((a, b) => Number(Boolean(b[0]?.priceList)) - Number(Boolean(a[0]?.priceList)) || Number(Boolean(b[0]?.preferred)) - Number(Boolean(a[0]?.preferred)));
  // Fair ordering: a large variant list must not hide every other material's offers.
  const catalog = [];
  // The price list is read first: its offers that fit a requested material go in before the round-robin.
  const priceListBucket = buckets.find((b) => b[0]?.priceList);
  if (priceListBucket) {
    // Sample Lumber offers that fit each requested material first (best fit first), then the rest of the list.
    const plSource = sources.find((s) => isPriceList(s) && sourceFresh(s));
    const order = new Map();
    for (const item of requestedItems) for (const o of matchPriceList(item, { source: plSource }).candidates.slice(0, 6)) if (!order.has(o.id)) order.set(o.id, order.size);
    priceListBucket.sort((x, y) => (order.get(x.offerId) ?? 1e9) - (order.get(y.offerId) ?? 1e9));
    catalog.push(...priceListBucket.slice(0, 40));
  }
  for (let rank = 0; rank < 30 && catalog.length < 100; rank++)
    for (const offers of buckets) {
      if (offers === priceListBucket) continue;
      if (offers[rank] && catalog.length < 100) catalog.push(offers[rank]);
    }
  return catalog;
}
function sheetSize(text) {
  const normalized = text
    .toLowerCase()
    .replace(/[′']/g, " ft ")
    .replace(/[″"]/g, " in ");
  const match = normalized.match(
    /(?<![\d/])(\d+(?:\.\d+)?)\s*(ft|feet|foot|in|inches|inch)?\s*[x×]\s*(\d+(?:\.\d+)?)\s*(ft|feet|foot|in|inches|inch)?\b/,
  );
  if (!match) return null;
  const units = [match[2], match[4]];
  const implied = units.find(Boolean) ?? "ft";
  return [
    Number(match[1]) *
      (/^(?:ft|feet|foot)$/.test(units[0] ?? implied) ? 12 : 1),
    Number(match[3]) *
      (/^(?:ft|feet|foot)$/.test(units[1] ?? implied) ? 12 : 1),
  ].sort((a, b) => a - b);
}
function sheetThickness(text) {
  // A sheet size ("48.5 x 96.5 in") is not a thickness.
  text = text.replace(/\d+(?:\.\d+)?\s*(?:ft|feet|foot|in|inches|inch|[′″'"])?\s*[x×]\s*\d+(?:\.\d+)?\s*(?:ft|feet|foot|in|inches|inch|[′″'"])?/gi, " ");
  const match = text
    .toLowerCase()
    .replace(/[″"]/g, " in ")
    .replace(/-/g, " ")
    .match(/(\d+\/\d+|\d+\.\d+)\s*(?:inches|inch|in)\b/);
  if (!match) {
    const metric=text.match(/(\d+(?:\.\d+)?)\s*mm\b/i);
    return metric?Number(metric[1])/25.4:null;
  }
  const [a, b] = match[1].split("/").map(Number);
  return b ? a / b : a;
}
// Pieces the job needs, from the row's own working, e.g. "about 4 tubes" or "6 rolls".
export function piecesNeeded(row) {
  const m=String(row.quantityBasis??'').match(/(\d+(?:\.\d+)?)\s*(?:tubes?|cartridges?|pieces?|pcs|cans?|rolls?|sheets?|bottles?|units?|screws?|nails?|bags?)\b/i);
  const n=m?Math.ceil(Number(m[1])):null;
  return n>0?n:null;
}
export function resolveOffer(row, source) {
  const offer = source?.offers?.find((o) => o.id === row.offerId);
  if (!offer)
    return { accepted: false, reason: "Choose an exact supplier offer." };
  if (row.matchStatus !== "matched")
    return { accepted: false, reason: "Product match is not confirmed." };
  if (
    offer.currency !== "CAD" ||
    !(offer.price > 0) ||
    !Number.isFinite(offer.price)
  )
    return { accepted: false, reason: "CAD price is not confirmed." };
  if (
    /outofstock|soldout|discontinued|preorder|backorder/i.test(
      offer.availability ?? "",
    )
  )
    return {
      accepted: false,
      reason: "Supplier lists this variant as unavailable.",
    };
  const species = (s) =>
    s
      .toLowerCase()
      .match(/\b(?:oak|pine|cedar|maple|birch|walnut|poplar)\b/g) ?? [];
  const description=((offer.productName??'')+' '+offer.name).toLowerCase();
  const brands=['titebond','blum','lepage','varathane','osmo','dap','fastcap'];
  if(brands.some(brand=>row.item.toLowerCase().includes(brand) && !description.includes(brand)))return {accepted:false,reason:'The requested brand is not confirmed.'};
  if(/titebond/i.test(row.item)){
    const requested=row.item.match(/titebond\s+(iii|ii|i)\b/i)?.[1]?.toLowerCase();
    if(requested && description.match(/titebond\s+(iii|ii|i)\b/i)?.[1]?.toLowerCase()!==requested)return {accepted:false,reason:'The Titebond formulation does not match.'};
    for(const feature of ['original','extend','dark','melamine','no run','no drip','quick','thick'])if(new RegExp('\\b'+feature+'\\b','i').test(row.item) && !description.includes(feature))return {accepted:false,reason:'The requested glue formulation is not confirmed.'};
  }
  const expected = species(row.item),
    actual = species((offer.productName ?? "") + " " + offer.name);
  if (
    expected.length &&
    !expected.some((x) => actual.includes(x))
  )
    return {
      accepted: false,
      reason: "Wood species does not match the requested material.",
    };
  const specification = (
    (offer.productName ?? "") +
    " " +
    offer.name
  ).toLowerCase();
  for (const type of ["white", "red"])
    if (
      new RegExp("\\b" + type + "[ -]+oak\\b", "i").test(row.item) &&
      !new RegExp("\\b" + type + "[ -]+oak\\b", "i").test(specification)
    )
      return {
        accepted: false,
        reason: "The requested oak type is not confirmed by this variant.",
      };
  for (const feature of [
    "marine",
    "fire[- ](?:retardant|rated)",
    "pressure[- ]treated",
  ]) {
    if (
      new RegExp("\\b" + feature + "\\b", "i").test(row.item) &&
      !new RegExp("\\b" + feature + "\\b", "i").test(specification)
    )
      return {
        accepted: false,
        reason: "The required material grade or treatment is not confirmed.",
      };
  }
  if (/plywood|\bmdf\b|sheet/i.test(row.item)) {
    const description = (offer.productName ?? "") + " " + offer.name;
    const expectedSize = sheetSize(row.item),
      actualSize = sheetSize(description);
    if(expectedSize && !actualSize)return {accepted:false,reason:'Supplier sheet dimensions are not confirmed.'};
    if (/\bmdf\b/i.test(row.item) && !/\bmdf\b|medium.density.fibre|medium.density.fiber/i.test(description))return {accepted:false,reason:'The sheet material is not confirmed as MDF.'};
    if (/plywood/i.test(row.item) && !/plywood|baltic\s+birch/i.test(description))return {accepted:false,reason:'The sheet material is not confirmed as plywood.'};
    if (
      expectedSize &&
      actualSize &&
      expectedSize.some((n, i) => Math.abs(n - actualSize[i]) > 0.5)
    )
      return {
        accepted: false,
        reason: "Sheet size does not match the requested material.",
      };
    const expectedThickness = sheetThickness(row.item),
      actualThickness = sheetThickness(description);
    if(expectedThickness!==null && actualThickness===null)return {accepted:false,reason:'Supplier sheet thickness is not confirmed.'};
    if (
      expectedThickness !== null &&
      actualThickness !== null &&
      Math.abs(expectedThickness - actualThickness) > 0.08
    )
      return {
        accepted: false,
        reason: "Sheet thickness does not match the requested material.",
      };
  }
  if(/\bsample\b/i.test(specification) && !/\bsample\b/i.test(row.item))return {accepted:false,reason:'A sample is not the full requested material.'};
  const pack=s=>{const m=s.match(/(?:pack of|box of|set of|set\/)\s*(\d+)|(\d+)\s*[- ]?(?:pack|pk|ct|count|piece|pcs)\b/i);return m?Number(m[1]??m[2]):null;};
  const expectedPack=pack(row.item);
  if(expectedPack && expectedPack!==offer.packSize)return {accepted:false,reason:'The requested pack quantity is not confirmed.'};
  // A bulk pack is not a match when the job needs only a few pieces of it (e.g. 4 tubes from a box of 20).
  const needed=piecesNeeded(row);
  if(offer.packSize>=10 && needed && needed<offer.packSize/2)return {accepted:false,reason:`This is a ${offer.packSize}-piece pack (${(offer.price/offer.packSize).toFixed(2)} each); the job needs about ${needed}. Use a smaller pack or single units.`};
  const volumes=s=>[...s.matchAll(/(\d+(?:\.\d+)?)\s*(ml|millilitres?|milliliters?|litres?|liters?|l|oz|gallons?|gal)\b/gi)].map(m=>({n:Number(m[1])* (/^(?:l|lit)/i.test(m[2])?1000:1),u:/^(?:ml|mill|l|lit)/i.test(m[2])?'ml':/^gal/i.test(m[2])?'gal':'oz'}));
  const expectedVolume=volumes(row.item),actualVolume=volumes(specification);
  if(expectedVolume.length && !expectedVolume.some(a=>actualVolume.some(b=>a.u===b.u && Math.abs(a.n-b.n)<Math.max(1,a.n*.01))))return {accepted:false,reason:'The requested container size is not confirmed.'};
  if(offer.purchaseUnit && /board.?foot|bdft|linear.?foot/i.test(offer.purchaseUnit) && !/board.?foot|bdft|linear.?foot|\bbf\b|\blf\b/i.test(row.unit))return {accepted:false,reason:'Convert the supplier foot-based price to the actual purchase unit first.'};
  if (/^pairs?$/i.test(row.unit) && offer.packSize !== 2)
    return {
      accepted: false,
      reason: "The supplier price is not confirmed as a pair.",
    };
  if (offer.packSize > 1 && !/pack|box|bundle|kit|pair/i.test(row.unit))
    return {
      accepted: false,
      reason: `This price is for a ${offer.packSize}-piece pack; confirm purchase units.`,
    };
  return { accepted: true, offer };
}

// Writers sometimes swap page and product IDs, or name a product page without choosing a variant.
// Repair only references that resolve unambiguously against supplied supplier records.
export function repairOfferReferences(materials, sources) {
  const byId = new Map(sources.map((s) => [s.id, s]));
  const ownerOfOffer = new Map();
  for (const s of sources) for (const o of s.offers ?? []) if (o.id) ownerOfOffer.set(o.id, s);
  return materials.map((row) => {
    if (row.matchStatus !== "matched") return row;
    let { sourceId, offerId } = row;
    const owner = offerId ? ownerOfOffer.get(offerId) : null;
    if (owner) return owner.id === sourceId ? row : { ...row, sourceId: owner.id };
    if (offerId && byId.has(offerId)) { sourceId ??= offerId; if (sourceId === offerId) offerId = null; }
    if (offerId && !ownerOfOffer.has(offerId)) offerId = null;
    const source = byId.get(sourceId);
    if (!source) return { ...row, sourceId: sourceId ?? null, offerId };
    let candidates = (source.offers ?? []).filter((o) => o.id && resolveOffer({ ...row, offerId: o.id }, source).accepted);
    const sizes = String(row.unit ?? "").match(/\d+(?:\.\d+)?/g) ?? [];
    const sized = candidates.filter((o) => sizes.every((n) => String(o.name ?? "").includes(n)));
    if (sizes.length && sized.length) candidates = sized;
    const prices = new Set(candidates.map((o) => o.price));
    const pick = candidates.length && prices.size === 1 ? candidates[0] : null;
    return { ...row, sourceId, offerId: pick?.id ?? offerId, ...(pick && candidates.length > 1 ? { variantNote: "Same price for every matching variant." } : {}) };
  });
}

const STOP = new Set(["in","inch","inches","x","ft","foot","feet","of","for","and","the","with","a","an","per","pack","each","mm","cm","l","ml"]);
const tokens = (text) => String(text ?? "").toLowerCase().replace(/([a-z])-(?=[a-z])/g, "$1 ").replace(/(\d),(?=\d{3}\b)/g, "$1").replace(/["”″]/g, " in ").split(/[^a-z0-9/.\-]+/).map((t) => t.replace(/^[.\-]+|[.\-]+$/g, "")).filter((t) => t && !STOP.has(t));
// For rows without an accepted supplier offer, use a supplied offer only when every meaningful word of the
// requested material appears in the product, the normal match rules accept it, and all such offers share one price.
export function autoMatchOffers(materials, sources) {
  return materials.map((row) => {
    if (row.matchStatus === "alternative") return row;
    const current = sources.find((s) => s.id === row.sourceId);
    if (resolveOffer(row, current).accepted) return row;
    const wanted = tokens(row.item);
    if (wanted.length < 2) return row;
    const sizes = (String(row.unit ?? "").replace(/(\d),(?=\d{3}\b)/g, "$1").match(/\d+(?:\.\d+)?/g) ?? []);
    const candidates = [];
    for (const s of sources) for (const o of s.offers ?? []) {
      if (!o.id) continue;
      const text = `${o.productName ?? ""} ${o.name ?? ""} ${s.title ?? ""}`;
      const have = new Set(tokens(text).flatMap((t) => [t, ...t.split("/")]));
      if (sizes.length && !sizes.every((n) => text.replace(/(\d),(?=\d{3}\b)/g, "$1").includes(n))) continue;
      if (!wanted.every((t) => have.has(t))) continue;
      const trial = { ...row, sourceId: s.id, offerId: o.id, matchStatus: "matched" };
      if (resolveOffer(trial, s).accepted) candidates.push({ trial, o, preferred: Boolean(s.preferred), fresh: sourceFresh(s), priceList: isPriceList(s) });
    }
    let pool = candidates.some((c) => c.fresh) ? candidates.filter((c) => c.fresh) : candidates;
    if (pool.some((c) => c.priceList)) pool = pool.filter((c) => c.priceList);
    else if (pool.some((c) => c.preferred)) pool = pool.filter((c) => c.preferred);
    if (!pool.length || new Set(pool.map((c) => c.o.price)).size !== 1) return row;
    return { ...pool[0].trial, excerpt: null, ...(pool.length > 1 ? { variantNote: "Same price for every matching variant." } : {}) };
  });
}
// Relevance for ranking pages: most meaningful words of the item appear, and the match rules accept it.
export function offerRelevant(item, offer, source, share = 0.6) {
  const wanted = tokens(item);
  if (!wanted.length) return false;
  const have = new Set(tokens(`${offer.productName ?? ""} ${offer.name ?? ""} ${source.title ?? ""}`).flatMap((t) => [t, ...t.split("/")]));
  if (wanted.filter((t) => have.has(t)).length / wanted.length < share) return false;
  return resolveOffer({ item, unit: offer.purchaseUnit ?? (offer.packSize > 1 ? "pack" : "each"), offerId: offer.id, matchStatus: "matched" }, source).accepted;
}

export const supplierOf = (s) => { try { return new URL(s.url).hostname.replace(/^www\./, ""); } catch { return ""; } };
// A store price list is always the first-choice store; your own preferred stores come next.
export const markPreferred = (sources, preferred = []) => { const set = new Set(preferred); return set.size || sources.some(isPriceList) ? sources.map((s) => ({ ...s, preferred: isPriceList(s) || set.has(supplierOf(s)) })) : sources; };
