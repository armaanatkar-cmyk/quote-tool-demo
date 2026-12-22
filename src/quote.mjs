import { isStairwork } from "../public/job-kind.js";
import { measuredReviewSchema } from "./measured-layout.mjs";
import { crewSettings, overheadCost } from "../public/crew-costs.js";
import { UserError } from "./errors.mjs";
import { accuracySchema, applyQuantityPlans, assessAccuracy } from "./accuracy.mjs";
import { resolveOffer, repairOfferReferences, autoMatchOffers } from "./catalog.mjs";
import { sourceFresh, staleReason, maxAgeOf, isPriceList } from "./freshness.mjs";
import { z } from "zod";
const amount = z.number().finite().nonnegative().max(1e5);
const text = z.string().max(3000);
/**
 * An allowance is a price PER PURCHASE UNIT. The model sometimes writes the whole line's range there
 * ($1,800 to $2,800) while its own note says "$10 to $16 per board foot"; multiplying that by the
 * quantity makes a six-figure line. When the note gives a per-unit range and the allowance is many times
 * larger, use the note's range.
 */
export function perUnitAllowance(allowance) {
  if (!allowance) return allowance;
  const stated = String(allowance.basis ?? "").match(/\$\s?(\d+(?:\.\d+)?)\s*(?:to|-|–|and)\s*\$?\s?(\d+(?:\.\d+)?)/i);
  if (!stated) return allowance;
  const low = Number(stated[1]), high = Number(stated[2]);
  if (!(low > 0) || high < low || allowance.low <= high * 5) return allowance;
  return { low, high, basis: `${allowance.basis} (Price per unit taken from this note.)` };
}
// Planning allowances are explicitly separate from verified supplier prices.
const allowanceSchema = z.object({
  low: amount.positive(), high: amount.positive(), basis: z.string().min(12).max(600),
}).strict().refine(r => r.high >= r.low, "Allowance upper bound must cover lower bound");
export const settingsSchema = z
  .object({
    hourlyRate: amount.nullable(),
    crewRates: z.object({ lead: amount, helper: amount }).strict().optional(),
    monthlyOverhead: amount.optional(),
    overheadPercent: amount.max(100).nullable().optional(),
    overheadPerHour: amount.nullable(),
    wastePercent: amount.max(100).nullable(),
    marginPercent: amount.max(95).nullable(),
    weeklyMinimum: amount.nullable().optional(),
  })
  .strict();
export const WEEKLY_MINIMUM = 5000, CREW_WEEK_HOURS = 80;
export const emptySettings = {
  hourlyRate: null,
  overheadPerHour: null,
  wastePercent: null,
  marginPercent: null,
};
const evidence = { sourceId: z.string().nullable(), excerpt: text.nullable() };
export const questionsSchema = z
  .array(
    z
      .object({
        label: z.string().min(1).max(240),
        placeholder: z.string().max(80),
        options: z.array(z.string().min(1).max(60)).max(4),
      })
      .strict(),
  )
  .max(3);
export const draftSchema = z
  .object({
    reply: text,
    questions: questionsSchema.default([]),
    quote: z
      .object({
        title: text,
        location: text,
        assumptions: z.array(text).max(15),
        accuracyInput: accuracySchema.nullable().optional(),
        planningHourlyRate: allowanceSchema.nullable().default(null),
        labor: z
          .array(
            z
              .object({
                task: text,
                hoursLow: amount,
                hoursHigh: amount,
                basis: text,
                calibrated: z.boolean().optional(),
                calibrationBase: z.object({low:amount,high:amount}).strict().nullish(),
                ...evidence,
              })
              .strict(),
          )
          .max(30),
        materials: z
          .array(
            z
              .object({
                item: text,
                purpose: z.string().max(160).optional(),
                quantityBasis: z.string().max(500).optional(),
                offerId: z.string().nullable().default(null),
                matchStatus: z
                  .enum(["matched", "alternative", "unconfirmed"])
                  .default("unconfirmed"),
                quantity: amount.nullable(),
                unit: text,
                unitPrice: amount.nullable(),
                allowance: allowanceSchema.nullable().default(null),
                quantityEstimated: z.boolean().optional(),
                currency: z.enum(["CAD", "unknown"]),
                ...evidence,
              })
              .strict(),
          )
          .max(40),
      })
      .strict()
      .nullable(),
  })
  .strict();
export const round = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
const sum = (values) => round(values.reduce((a, b) => a + b, 0));
const normalize = (s) => s.toLowerCase().replace(/\s+/g, " ").trim();
export function evidenceFor(row, sources) {
  const s = sources.find((s) => s.id === row.sourceId);
  return s &&
    row.excerpt?.length >= 12 &&
    normalize(s.text).includes(normalize(row.excerpt))
    ? s
    : null;
}
// `now` lets a rate or hours edit keep the freshness the supplier prices had when they were checked.
export function calculateQuote(input, sources, settings = emptySettings, confirmedMaterials = [], { now = Date.now() } = {}) {
  const {measurementLayout:providedLayout,...draftInput}=input;
  const q = applyQuantityPlans(draftSchema.shape.quote.unwrap().parse(draftInput), input.accuracyInput);
  q.materials = autoMatchOffers(repairOfferReferences(q.materials, sources), sources);
  settings = crewSettings(settingsSchema.parse(settings));
  const flags = [
    "No DemoShop actual-job history supplied. Outside comparisons need human review.",
  ];
  const labor = q.labor.map((r, i) => {
    if (r.hoursHigh < r.hoursLow)
      throw new UserError("Labor upper hours must be at least lower hours.");
    const cited = evidenceFor(r, sources);
    const source =
      cited && /\d[\s\S]*?(?:hours?|hrs?|minutes?)\b/i.test(r.excerpt)
        ? cited
        : null;
    if (!source)
      flags.push(
        `${r.task}: provisional AI hours; no verified matching excerpt.`,
      );
    return {
      ...r,
      id: `labor-${i}`,
      sourceId: source?.id ?? null,
      evidenceStatus: source ? "outside comparison" : "provisional estimate",
      hoursLow: round(r.hoursLow),
      hoursHigh: round(r.hoursHigh),
      costLow:
        settings.hourlyRate === null
          ? null
          : round(round(r.hoursLow) * settings.hourlyRate),
      costHigh:
        settings.hourlyRate === null
          ? null
          : round(round(r.hoursHigh) * settings.hourlyRate),
    };
  });
  const materials = q.materials.map((r, i) => {
    const linked = sources.find((s) => s.id === r.sourceId);
    const source = evidenceFor(r, sources);
    // A cited page is insufficient: its excerpt must contain the quoted numeric price.
    const prices = [
      ...(r.excerpt ?? "").matchAll(
        /(?:\$|CAD\s*|["']price["']\s*:\s*["']?)(\d[\d,]*(?:\.\d{1,2})?)/gi,
      ),
    ].map((m) => Number(m[1].replaceAll(",", "")));
    const structuredExpected =
      linked?.catalogVersion === 2 || linked?.offers?.some((offer) => offer.id);
    const resolved = resolveOffer(r, linked);
    const chosen = resolved.accepted ? resolved.offer : null;
    const excerptPrice =
      !structuredExpected &&
      !r.offerId &&
      source &&
      !/\/(?:categories|collections|search)(?:[/?]|$)/i.test(
        source.url ?? "",
      ) &&
      /\bCAD\b|Canadian dollars/i.test(r.excerpt) &&
      r.currency === "CAD" &&
      r.unitPrice > 0 &&
      prices.includes(r.unitPrice);
    const supplied = confirmedMaterials.find(edit => edit.item === r.item);
    const userPrice = supplied?.unitPrice != null && Number.isFinite(supplied.unitPrice) && supplied.unitPrice > 0 && supplied.unitPrice <= 1e5 ? supplied.unitPrice : null;
    const learnedPrice = userPrice !== null && Boolean(supplied?.learned);
    const verified = Boolean(chosen || userPrice !== null);
    // A number read from page text is only a planning figure until someone confirms it.
    const pagePrice = !verified && excerptPrice ? r.unitPrice : null;
    const price = userPrice ?? chosen?.price ?? null;
    const priceSource = chosen ? linked : pagePrice !== null ? source : null;
    const stale = Boolean(userPrice === null && priceSource && !sourceFresh(priceSource, now));
    const priceIssue = userPrice === null && structuredExpected && !chosen ? resolved.reason : null;
    if (pagePrice !== null && !stale)
      flags.push(`${r.item}: price seen on a web page, not confirmed for this exact product.`);
    else if (!verified || stale)
      flags.push(
        `${r.item}: ${stale ? staleReason(priceSource) : "CAD price not verified"}; excluded from complete total.`,
      );
    if (priceIssue) flags.push(`${r.item}: ${priceIssue}`);
    const quantity =
      r.quantity === null
        ? null
        : /^(box(?:es)?|packs?|boards?|panels?|sheets?|tubes?|cans?|each|pieces?|pairs?|bundles?|kits?)$/i.test(
              r.unit.trim(),
            )
          ? Math.ceil(r.quantity)
          : r.quantity;
    // A quantity the user locked in is confirmed, not an estimate.
    const userQuantity = Boolean(supplied?.keepQuantity) && supplied.quantity === r.quantity && r.quantity > 0;
    const quantityEstimated = userQuantity ? false : r.quantityEstimated;
    if (quantity === null || quantity === 0 || quantityEstimated)
      flags.push(`${r.item}: purchase quantity needs confirmation${quantityEstimated ? " (estimated from assumed size)" : ""}.`);
    const allowance = verified || r.matchStatus === "alternative" ? null
      : pagePrice !== null && !stale
        ? { low: pagePrice, high: pagePrice, basis: "Price seen on a supplier web page. Not confirmed as this exact product, size or pack." }
        : perUnitAllowance(r.allowance);
    if (allowance && pagePrice === null) flags.push(`${r.item}: AI planning allowance, not a checked supplier price. ${allowance.basis}`);
    return {
      ...r,
      allowance,
      estimatedLineLow: allowance && quantity > 0 ? round(quantity * allowance.low) : null,
      estimatedLineHigh: allowance && quantity > 0 ? round(quantity * allowance.high) : null,
      quantity,
      ...(quantityEstimated === undefined ? {} : { quantityEstimated }),
      priceOrigin: learnedPrice ? "learned" : userPrice !== null ? "user" : verified ? "supplier" : "estimate",
      ...(learnedPrice ? { learnedAt: supplied.learnedAt ?? null, learnedOld: Boolean(supplied.old) } : {}),
      id: `material-${i}`,
      sourceId: userPrice !== null ? null : linked?.id ?? null,
      unitPrice: verified ? round(price) : null,
      offerId: chosen?.id ?? r.offerId,
      currency: userPrice !== null ? "CAD" : chosen?.currency ?? r.currency,
      productUrl: chosen?.url ?? linked?.url ?? null,
      matchedVariant: chosen && !r.variantNote ? chosen.name : null,
      sku: chosen?.sku ?? null,
      supplier: linked?.supplierName ?? null,
      priceScope: userPrice!==null?"user":linked?.priceScope ?? "online",
      storeId: linked?.storeId ?? null,
      priceCheckedAt: linked?.fetchedAt ?? null,
      priceMaxAgeMs: linked ? maxAgeOf(linked) : 86400000,
      ...(isPriceList(linked) && chosen && userPrice === null ? { priceListDate: linked.priceList.date } : {}),
      availability: chosen?.availability ?? null,
      priceIssue,
      priceMethod: learnedPrice ? "your usual price" : userPrice !== null ? "user-entered price" : chosen?.method ?? (pagePrice !== null && !stale ? "page excerpt" : null),
      lineTotal:
        verified && quantity !== null && quantity > 0
          ? round(quantity * round(price))
          : null,
      evidenceStatus: learnedPrice ? "Your usual price · not web-verified" : userPrice !== null ? "User-entered price · not web-verified" : verified
        ? stale
          ? "stale price"
          : isPriceList(linked) ? `${linked.supplierName} price list of ${linked.priceList.date}; confirm the price when you order` : "Exact supplier offer; confirm store and pack size"
        : pagePrice !== null ? "Price seen on a web page · confirm before relying on it"
        : allowance ? "Estimated allowance · supplier price unavailable" : "price needed",
      stale: Boolean(stale),
    };
  });
  const hoursLow = sum(labor.map((r) => r.hoursLow)),
    hoursHigh = sum(labor.map((r) => r.hoursHigh));
  // Suggested alternatives are not part of the job until approved: they never add cost or block completeness.
  const required = materials.filter((r) => r.matchStatus !== "alternative");
  const knownMaterials = sum(required.map((r) => r.lineTotal ?? 0));
  const materialsComplete =
    required.length > 0 &&
    required.every((r) => r.lineTotal !== null && !r.stale && !r.quantityEstimated);
  const laborLow =
    settings.hourlyRate === null ? null : sum(labor.map((r) => r.costLow));
  const laborHigh =
    settings.hourlyRate === null ? null : sum(labor.map((r) => r.costHigh));
  const waste =
    settings.wastePercent === null || !materialsComplete
      ? null
      : round((knownMaterials * settings.wastePercent) / 100);
  const overheadLowRaw = overheadCost(settings, hoursLow, laborLow ?? 0, knownMaterials, waste ?? 0);
  const overheadHighRaw = overheadCost(settings, hoursHigh, laborHigh ?? 0, knownMaterials, waste ?? 0);
  const overheadLow = overheadLowRaw === null ? null : round(overheadLowRaw);
  const overheadHigh = overheadHighRaw === null ? null : round(overheadHighRaw);
  if (Object.hasOwn(settings, 'overheadPercent') && settings.overheadPercent === null)
    flags.push('Choose this job’s overhead contribution. Monthly overhead is not added to each job.');
  for (const [key, label] of Object.entries({
    hourlyRate: "Hourly labor rate",
    overheadPerHour: "Overhead per hour",
    wastePercent: "Material waste",
    marginPercent: "Profit margin",
  }))
    if (settings[key] === null) flags.push(`${label} not supplied.`);
  const procurement = q.accuracyInput?.procurement;
  const deliveryKnown = procurement?.deliveryLow != null && procurement?.deliveryHigh != null;
  const deliveryLow = deliveryKnown ? procurement.deliveryLow : 0;
  const deliveryHigh = deliveryKnown ? procurement.deliveryHigh : 0;
  const complete =
    materialsComplete &&
    labor.length > 0 &&
    [laborLow, waste, overheadLow, settings.marginPercent].every(
      (n) => n !== null,
    );
  const priceLow = complete
    ? round(
        (laborLow + knownMaterials + waste + overheadLow + deliveryLow) /
          (1 - settings.marginPercent / 100),
      )
    : null;
  const priceHigh = complete
    ? round(
        (laborHigh + knownMaterials + waste + overheadHigh + deliveryHigh) /
          (1 - settings.marginPercent / 100),
      )
    : null;
  // Business floor: a crew week (two people × 40 h = 80 worker-hours) is never priced under the weekly minimum.
  const weekly = settings.weeklyMinimum === undefined ? WEEKLY_MINIMUM : settings.weeklyMinimum;
  const floor = (hours) => (weekly && hours ? round((weekly * hours) / CREW_WEEK_HOURS) : 0);
  const floored = (price, hours) => (price === null ? null : Math.max(price, floor(hours)));
  const priceLowFinal = floored(priceLow, hoursLow), priceHighFinal = floored(priceHigh, hoursHigh);
  if (weekly && ((priceLow !== null && priceLowFinal > priceLow) || (priceHigh !== null && priceHighFinal > priceHigh)))
    flags.push(`Raised to your minimum of $${weekly.toLocaleString("en-CA")} per crew week (two people, 40 hours each).`);
  // Never promote estimated costs into the verified customer-price calculation.
  const included = materials.filter(r => r.matchStatus !== "alternative");
  const planningMaterialsComplete = included.length > 0 && included.every(r =>
    r.quantity > 0 && ((r.lineTotal !== null && !r.stale) || r.estimatedLineLow !== null));
  const materialBudgetLow = planningMaterialsComplete
    ? sum(included.map(r => r.lineTotal ?? r.estimatedLineLow)) : null;
  const materialBudgetHigh = planningMaterialsComplete
    ? sum(included.map(r => r.lineTotal ?? r.estimatedLineHigh)) : null;
  const rateLow = settings.hourlyRate ?? q.planningHourlyRate?.low ?? null;
  const rateHigh = settings.hourlyRate ?? q.planningHourlyRate?.high ?? null;
  const budgetReady = planningMaterialsComplete && labor.length > 0 && rateLow !== null;
  const budgetExclusions = [];
  if (procurement?.deliveryLow == null || procurement?.deliveryHigh == null) budgetExclusions.push("Delivery");
  if (procurement?.taxPercent == null) budgetExclusions.push("tax");
  if (overheadLow === null) budgetExclusions.push("company overhead");
  if (settings.marginPercent === null) budgetExclusions.push("profit margin");
  if (settings.wastePercent === null) budgetExclusions.push("material waste");
  const planningTotal = (hours, rate, material, delivery) => round(
    (hours * rate + (overheadCost(settings, hours, hours * rate, material, material * (settings.wastePercent ?? 0) / 100) ?? 0) + material * (1 + (settings.wastePercent ?? 0) / 100) + delivery) /
    (1 - (settings.marginPercent ?? 0) / 100));
  const budget = {
    low: budgetReady ? floored(planningTotal(hoursLow, rateLow, materialBudgetLow, deliveryLow), hoursLow) : null,
    high: budgetReady ? floored(planningTotal(hoursHigh, rateHigh, materialBudgetHigh, deliveryHigh), hoursHigh) : null,
    materialsLow: materialBudgetLow, materialsHigh: materialBudgetHigh,
    hourlyRateLow: rateLow, hourlyRateHigh: rateHigh,
    rateEstimated: settings.hourlyRate === null && q.planningHourlyRate !== null,
    rateBasis: settings.crewRates ? `Two-person crew: lead $${settings.crewRates.lead}/h + helper $${settings.crewRates.helper}/h including employer costs. Total worker-hours × $${settings.hourlyRate}/h; helper monthly pay is not added again.` : settings.hourlyRate === null ? q.planningHourlyRate?.basis ?? null : "Your configured labor rate",
    exclusions: budgetExclusions,
    estimatedMaterials: included.filter(r => r.allowance).length,
  };
  flags.push(
    procurement?.taxPercent == null ? "Taxes excluded. Site measurement, scope, product suitability and supplier/store pricing need confirmation." : "Entered tax rate is shown separately. Site scope, product suitability and supplier confirmations still need review.",
  );
  const result = {
    ...q,
    ...(providedLayout?{measurementLayout:measuredReviewSchema.parse(providedLayout)}:{}),
    labor,
    materials,
    settings,
    budget,
    totals: {
      hoursLow,
      hoursHigh,
      knownMaterials,
      materialsComplete,
      laborLow,
      laborHigh,
      waste,
      overheadLow,
      overheadHigh,
      priceLow: priceLowFinal,
      priceHigh: priceHighFinal,
    },
    flags,
    status: "draft — human review required",
    currency: "CAD",
  };
  result.accuracy = assessAccuracy(result);
  result.deliveredCost = {
    deliveryLow: deliveryKnown ? procurement.deliveryLow : null, deliveryHigh: deliveryKnown ? procurement.deliveryHigh : null,
    taxPercent: procurement?.taxPercent ?? null,
    taxLow: budget.low!==null && procurement?.taxPercent!=null ? round(budget.low*procurement.taxPercent/100) : null,
    taxHigh: budget.high!==null && procurement?.taxPercent!=null ? round(budget.high*procurement.taxPercent/100) : null,
    basis: 'Delivery is a job cost before margin; user-confirmed tax rate applies to the customer subtotal.',
    reference: procurement?.reference ?? '', checkedAt: procurement?.checkedAt ?? '',
  };
  result.deliveredCost.totalLow = result.deliveredCost.taxLow!==null ? round(budget.low+result.deliveredCost.taxLow) : null;
  result.deliveredCost.totalHigh = result.deliveredCost.taxHigh!==null ? round(budget.high+result.deliveredCost.taxHigh) : null;
  // The strict scope checks only apply to stair jobs; other jobs rely on prices, quantities and business costs.
  if (!result.accuracy.customerReady && isStairwork(q.title)) {
    result.totals.priceLow = null; result.totals.priceHigh = null;
    result.status = 'Incomplete planning budget';
  }
  return result;
}

// Rebuild the writer-shaped draft from a calculated quote (used for restore and options).
export function rawDraft(quote) {
  const shape = draftSchema.shape.quote.unwrap().shape;
  const pick = (value, fields) => Object.fromEntries(Object.keys(fields).filter((k) => value[k] !== undefined).map((k) => [k, value[k]]));
  const raw = pick(quote, shape);
  if(quote.measurementLayout)raw.measurementLayout=quote.measurementLayout;
  // A recalculation reads the page price again, so an unconfirmed row keeps its "seen online" label and link.
  raw.materials = quote.materials.map((r) => ({ ...pick(r, shape.materials.element.shape), ...(r.priceMethod === "page excerpt" ? { unitPrice: r.allowance.low } : {}) }));
  raw.labor = quote.labor.map((r) => pick(r, shape.labor.element.shape));
  return structuredClone(raw);
}
