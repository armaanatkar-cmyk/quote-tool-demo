import { isStairwork } from "../public/job-kind.js";

/**
 * Learning from the owner's own corrections.
 *
 * Every time the owner changes hours or a material price (on the quote, in chat, or on the hours step before
 * approval) the app keeps ONE small correction per job and thing changed. Rules are worked out from those
 * corrections by plain arithmetic, never by a model, so the same corrections always give the same numbers:
 *
 *  - Hours: a ratio against the counted formula ("this kind of job runs 1.25x the formula"). Because the formula
 *    already counts pull-outs, boxes and so on, the ratio scales to bigger and smaller jobs by itself.
 *  - Material prices: the owner's price for a named material and pack, used again on later quotes.
 *  - On the SAME job the owner's numbers are applied exactly, so regenerating gives the same figures.
 *  - On OTHER jobs a rule grows with evidence: one job counts half, two three-quarters, then more. It is the
 *    median of the latest ratio from each job, so one odd job cannot swing everything.
 *
 * It only ever scales the single hours formula; it is never a second source of hours.
 */
export const MIN_CHANGE = 0.03;          // a change smaller than 3% is not a correction
export const RATIO_LIMITS = [0.5, 2.2];  // a learned factor never goes outside this range
export const OLD_PRICE_DAYS = 180;

const mid = (r) => (r && Number.isFinite(r.low) && Number.isFinite(r.high) ? (r.low + r.high) / 2 : null);
const r2 = (n) => Math.round(n * 100) / 100;
const clamp = (v) => Math.min(RATIO_LIMITS[1], Math.max(RATIO_LIMITS[0], v));
const median = (v) => { const s = [...v].sort((a, b) => a - b); const m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const weight = (jobs) => 1 - 0.5 ** jobs; // 1 job: 0.5, 2: 0.75, 3: 0.875 ...

/** Words of a name, order and plural ignored, so "Birch plywood 3/4 in" matches "3/4 in birch plywood". */
const tokens = (s) => [...new Set(String(s ?? "").toLowerCase().replace(/[^a-z0-9/.]+/g, " ").split(" ").filter(Boolean).map((w) => (w.length > 3 ? w.replace(/s$/, "") : w)))].sort();
export const nameKey = (s) => tokens(s).join(" ");
export const materialKey = (item, unit) => `${nameKey(item)}|${nameKey(unit)}`;
export const taskKey = (task) => String(task ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

export const FAMILY_LABELS = {
  "pull-out storage": "Pull-out storage",
  "wall unit": "Whole-wall units",
  cabinets: "Cabinets",
  stairs: "Stairs",
  panelling: "Slat and panel walls",
  general: "Other jobs",
};
/** The kind of job, so a correction on stairs never changes cabinet hours. */
export function quoteFamily(title = "") {
  if (isStairwork(title)) return "stairs";
  if (/\b(?:slat|panell?ing|accent wall|wainscot)\b/i.test(title)) return "panelling";
  if (/\bpull-?outs?\b/i.test(title)) return "pull-out storage";
  return "general";
}

const pct = (ratio) => `${ratio >= 1 ? "+" : "−"}${Math.abs(Math.round((ratio - 1) * 100))}%`;
const money = (n) => `$${n.toLocaleString("en-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

// ---------- Making corrections ----------

const base = (chatId, chatTitle, now) => ({ chatId, chatTitle: String(chatTitle ?? "").slice(0, 80), updatedAt: now, scope: "always", paused: false });

/** The owner changed the total hours of a job. Null when nothing meaningful changed. */
export function hoursCorrection({ chatId, chatTitle, family, before, after, scope = "always", now = new Date().toISOString() }) {
  const id = `${chatId}|hours|${family}`;
  const b = mid(before), a = mid(after);
  if (!(b > 0) || !(a >= 0) || !Number.isFinite(a)) return null;
  const ratio = a / b;
  if (Math.abs(ratio - 1) < MIN_CHANGE) return { remove: id };
  return { ...base(chatId, chatTitle, now), id, kind: "hours", key: family, family, ratio: r2(ratio), before, after, scope };
}
/** The owner changed one labour row. */
export function taskCorrection({ chatId, chatTitle, task, before, after, scope = "always", now = new Date().toISOString() }) {
  const key = taskKey(task), id = `${chatId}|task|${key}`;
  const b = mid(before), a = mid(after);
  if (!key || !(b > 0) || !(a >= 0) || !Number.isFinite(a)) return null;
  const ratio = a / b;
  if (Math.abs(ratio - 1) < MIN_CHANGE) return { remove: id };
  return { ...base(chatId, chatTitle, now), id, kind: "task", key, task, ratio: r2(ratio), before, after, scope };
}
/** The owner typed a price for a material. */
export function materialCorrection({ chatId, chatTitle, item, unit, unitPrice, before = null, scope = "always", now = new Date().toISOString() }) {
  const key = materialKey(item, unit);
  if (!nameKey(item) || !(unitPrice > 0) || !Number.isFinite(unitPrice)) return null;
  if (before > 0 && Math.abs(unitPrice - before) / before < 0.005) return null;
  return { ...base(chatId, chatTitle, now), id: `${chatId}|material|${key}`, kind: "material", key, item, unit, unitPrice: r2(unitPrice), before, scope };
}

/**
 * Works out which corrections a finished quote reveals. The quote must already carry its `learning` summary
 * (unscaled hours) and the previous quote its own, so a rule that was applied is never learned again.
 */
export function correctionsFromEdit({ chat, quote, previous, revision, hoursEdited = false, inventoryFamily = null, hoursBase = null, now }) {
  const out = [];
  const chatId = chat.id, chatTitle = chat.title;
  const scope = revision?.learn === false ? "job" : "always";
  const family = inventoryFamily ?? quoteFamily(quote.title);
  const final = { low: quote.totals.hoursLow, high: quote.totals.hoursHigh };
  const typedRows = [];
  if (revision?.labor?.length && previous) {
    for (const edit of revision.labor) {
      const old = previous.labor.find((r) => r.id === edit.rowId);
      if (!old) continue;
      const was = { low: old.hoursLow, high: old.hoursHigh };
      if (Math.abs(mid(was) - (edit.hoursLow + edit.hoursHigh) / 2) < 0.25) continue;
      typedRows.push({ old, edit });
    }
  }
  const wholeJob = hoursEdited || Boolean(revision?.totalWorkerHours) || (inventoryFamily && typedRows.length > 0);
  if (wholeJob && hoursBase) {
    const c = hoursCorrection({ chatId, chatTitle, family, before: hoursBase, after: final, scope, now });
    if (c) out.push(c);
  } else if (!inventoryFamily) {
    // A job without a counted drawing: learn row by row, from the writer's own number for that row.
    for (const { old, edit } of typedRows) {
      const origin = previous.learning?.taskBase?.[taskKey(old.task)] ?? old.calibrationBase ?? { low: old.hoursLow, high: old.hoursHigh };
      const c = taskCorrection({ chatId, chatTitle, task: old.task, before: origin, after: { low: edit.hoursLow, high: edit.hoursHigh }, scope, now });
      if (c) out.push(c);
    }
  }
  for (const edit of revision?.materials ?? []) {
    if (!(edit.unitPrice > 0)) continue;
    const old = previous?.materials.find((r) => r.id === edit.rowId);
    const c = materialCorrection({ chatId, chatTitle, item: edit.item ?? old?.item, unit: edit.unit ?? old?.unit, unitPrice: edit.unitPrice, before: old?.unitPrice ?? null, scope, now });
    if (c) out.push(c);
  }
  return out;
}

// ---------- Turning corrections into rules ----------

export const emptyRules = () => ({ enabled: false, hours: {}, tasks: {}, pins: {}, materials: {} });

function ratioRule(rows, chatId) {
  const mine = rows.find((c) => c.chatId === chatId);
  const latestPerJob = new Map();
  for (const c of [...rows].sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))) {
    if (c.scope === "always" && !latestPerJob.has(c.chatId)) latestPerJob.set(c.chatId, c.ratio);
  }
  const ratios = [...latestPerJob.values()].slice(0, 8);
  const jobs = ratios.length;
  if (mine) return { factor: r2(clamp(mine.ratio)), exact: true, jobs: Math.max(jobs, 1) };
  if (!jobs) return null;
  const factor = r2(1 + (clamp(median(ratios)) - 1) * weight(jobs));
  return Math.abs(factor - 1) < MIN_CHANGE ? null : { factor, exact: false, jobs };
}

/** Rules for one job (`chatId`), from every saved correction that is not paused. */
export function learnRules(corrections = [], { chatId = null, enabled = true } = {}) {
  const rules = { ...emptyRules(), enabled };
  if (!enabled) return rules;
  const live = corrections.filter((c) => !c.paused);
  const groups = (kind) => Object.groupBy(live.filter((c) => c.kind === kind), (c) => c.key);
  for (const [key, rows] of Object.entries(groups("hours"))) { const r = ratioRule(rows, chatId); if (r) rules.hours[key] = r; }
  for (const [key, rows] of Object.entries(groups("task"))) {
    const r = ratioRule(rows, chatId);
    if (r) rules.tasks[key] = r;
    const mine = rows.find((c) => c.chatId === chatId);
    if (mine?.after) rules.pins[key] = mine.after;
  }
  for (const [key, rows] of Object.entries(groups("material"))) {
    const mine = rows.find((c) => c.chatId === chatId);
    const pool = [...rows].filter((c) => c.scope === "always" || c.chatId === chatId).sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
    const pick = mine ?? pool[0];
    if (!pick) continue;
    const days = (Date.now() - Date.parse(pick.updatedAt)) / 86400000;
    rules.materials[key] = { item: pick.item, unit: pick.unit, unitPrice: pick.unitPrice, at: pick.updatedAt, jobs: new Set(pool.map((c) => c.chatId)).size, exact: Boolean(mine), old: Number.isFinite(days) && days > OLD_PRICE_DAYS };
  }
  return rules;
}

export const hoursRule = (rules, family) => rules?.hours?.[family] ?? null;

/** The owner's prices to use for these material rows (only rows whose name and pack match a learned price). */
export function learnedPrices(rows = [], rules) {
  const out = [];
  for (const row of rows) {
    const rule = rules?.materials?.[materialKey(row.item, row.unit)];
    if (rule) out.push({ item: row.item, unit: row.unit, unitPrice: rule.unitPrice, learned: true, learnedAt: rule.at, learnedJobs: rule.jobs, old: rule.old });
  }
  return out;
}
/** Revision prices the owner just typed win; learned prices fill the rows they left without one. */
export function withLearnedPrices(confirmed = [], rows = [], rules) {
  const learned = learnedPrices(rows, rules);
  if (!learned.length) return confirmed;
  const typed = new Set(confirmed.filter((e) => e.unitPrice > 0).map((e) => e.item));
  return [...confirmed.filter((e) => e.unitPrice > 0 || !learned.some((l) => l.item === e.item)), ...learned.filter((l) => !typed.has(l.item))];
}

/** Adds learned task and job-kind factors to the completed-jobs calibration the writer's hours already go through. */
export function learnedCalibration(cal, rules, family) {
  const tasks = Object.fromEntries(Object.entries(rules?.tasks ?? {}).map(([k, r]) => [k, { factor: r.factor, jobs: r.jobs, learned: true }]));
  const job = hoursRule(rules, family);
  if (!Object.keys(tasks).length && !job) return cal;
  return { ...cal, taskFactors: { ...(cal?.taskFactors ?? {}), ...tasks }, ...(job ? { hoursFactor: job.factor, hoursJobs: job.jobs, learned: true } : {}) };
}

/** Rows the owner already set on THIS job keep those exact hours when the quote is made again. */
export function applyPins(draft, rules) {
  const pins = rules?.pins;
  if (!draft || !pins || !Object.keys(pins).length) return draft;
  return { ...draft, labor: draft.labor.map((r) => { const p = pins[taskKey(r.task)]; return p ? { ...r, hoursLow: p.low, hoursHigh: p.high, sourceId: null, excerpt: null, basis: "Hours you set on this job; kept when the quote is made again." } : r; }) };
}

// ---------- Saying it in plain English ----------

/** What the next quote will use, in everyday words (shown on the quote and in settings). */
export function appliedRules(rules, { family = null, materials = [] } = {}) {
  const out = [];
  const job = family && hoursRule(rules, family);
  if (job) out.push({ kind: "hours", text: `${FAMILY_LABELS[family] ?? "These jobs"}: hours ${pct(job.factor)} from your own changes${job.exact ? " on this job" : ` (${job.jobs} job${job.jobs > 1 ? "s" : ""})`}.` });
  for (const row of materials) {
    const rule = rules?.materials?.[materialKey(row.item, row.unit)];
    if (rule) out.push({ kind: "material", text: `${row.item}: your usual price ${money(rule.unitPrice)} per ${row.unit}${rule.old ? " (set a while ago, worth a check)" : ""}.` });
  }
  return out;
}

const when = (iso) => new Date(iso).toLocaleDateString("en-CA", { month: "short", day: "numeric" });
/** One line per saved correction for the "What I've learned" list. */
export function describeCorrection(c) {
  const where = c.scope === "job" ? "this job only" : "all similar jobs";
  const from = c.chatTitle ? `from “${c.chatTitle}”` : "";
  if (c.kind === "hours") return { text: `${FAMILY_LABELS[c.family] ?? c.family}: you set hours ${pct(c.ratio)} against the formula (${c.after.low}–${c.after.high} h).`, where, from };
  if (c.kind === "task") return { text: `“${c.task}”: you set hours ${pct(c.ratio)} (${c.after.low}–${c.after.high} h).`, where, from };
  return { text: `${c.item}: you use ${money(c.unitPrice)} per ${c.unit}.`, where, from };
}

/** The saved quote's learning summary: the unscaled hours the corrections are measured against. */
export function learningMeta({ family, hoursBase, rules, quote, materials, previous = null }) {
  const taskBase = {};
  for (const r of quote?.labor ?? []) {
    const key = taskKey(r.task);
    // A row the owner typed keeps the writer's original number as its yardstick.
    if (/^Hours supplied by you|^Hours you set/.test(r.basis ?? "")) { if (previous?.taskBase?.[key]) taskBase[key] = previous.taskBase[key]; continue; }
    taskBase[key] = r.calibrationBase ?? { low: r.hoursLow, high: r.hoursHigh };
  }
  return { family, hoursBase, taskBase, applied: appliedRules(rules, { family, materials: materials ?? quote?.materials ?? [] }) };
}

const confidence = (jobs) => (jobs >= 3 ? "confident" : jobs === 2 ? "growing" : "just starting");
/** The "What I've learned" panel: what the next quote on ANY job will use, then each saved correction. */
export function learningOverview(corrections = [], enabled = true) {
  const rules = learnRules(corrections, { chatId: null, enabled: true });
  const summary = [
    ...Object.entries(rules.hours).map(([family, r]) => ({ kind: "hours", text: `${FAMILY_LABELS[family] ?? family}: hours ${pct(r.factor)} from the counted formula`, jobs: r.jobs, confidence: confidence(r.jobs) })),
    ...Object.entries(rules.tasks).map(([key, r]) => ({ kind: "task", text: `“${corrections.find((c) => c.kind === "task" && c.key === key)?.task ?? key}” hours ${pct(r.factor)}`, jobs: r.jobs, confidence: confidence(r.jobs) })),
    ...Object.values(rules.materials).map((r) => ({ kind: "material", text: `${r.item}: ${money(r.unitPrice)} per ${r.unit}${r.old ? " (set a while ago)" : ""}`, jobs: r.jobs, confidence: "your price" })),
  ];
  return {
    enabled,
    summary,
    items: corrections.map((c) => ({ id: c.id, kind: c.kind, paused: Boolean(c.paused), scope: c.scope, updatedAt: c.updatedAt, ...describeCorrection(c), when: when(c.updatedAt) })),
  };
}

/** Approval is evidence even when no values were edited. Never re-learn inherited prices. */
export function correctionsFromConfirmation({chat, quote, corrections = [], now = new Date().toISOString()}) {
  const common = {chatId: chat.id, chatTitle: chat.title, now};
  const rows = [];
  const before = quote.learning?.hoursBase;
  const family = quote.learning?.family ?? quoteFamily(quote.title);
  const hours = before && hoursCorrection({...common, family, before, after: {low: quote.totals.hoursLow, high: quote.totals.hoursHigh}});
  const typedTasks = (quote.labor ?? []).filter(r => /^Hours supplied by you|^Hours you set/.test(r.basis ?? ''));
  if (typedTasks.length && corrections.some(c => c.chatId === chat.id && c.kind === 'task')) {
    for (const row of typedTasks) {
      const origin = quote.learning?.taskBase?.[taskKey(row.task)];
      const correction = origin && taskCorrection({...common, task: row.task, before: origin, after: {low: row.hoursLow, high: row.hoursHigh}});
      if (correction) rows.push(correction);
    }
  } else if (hours && !(quote.learning?.applied ?? []).some(r => r.kind === 'hours') ) rows.push(hours);
  for (const row of corrections.filter(c => c.chatId === chat.id && c.scope === 'job' && c.kind === 'hours' && c.family === family && !c.paused)) {
    if (!rows.some(c => c.id === row.id || c.remove === row.id)) rows.push({...row, scope: 'always', updatedAt: now});
  }
  for (const row of quote.materials ?? []) {
    if (row.allowance || !['supplier', 'user'].includes(row.priceOrigin)) continue;
    const correction = materialCorrection({...common, item: row.item, unit: row.unit, unitPrice: row.unitPrice});
    if (correction) rows.push(correction);
  }
  return rows;
}
