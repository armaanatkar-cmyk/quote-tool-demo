import { priceSummary } from '../public/price-summary.js';
import { QUOTE_BUBBLES, REFRESH_BUBBLE, cad, hoursLabel } from '../public/quote-table.js';
import { plainExplanation, materialPriceNote } from '../public/quote-notes.js';

// "Show the materials", "what are the hours?", "where do the prices come from?": answered from the saved quote, no model needed.
// Anything with a number in it, or that starts like an instruction, is left to the agent.
const ASKING = /^(?:please\s+)?(?:(?:can|could|would) you\s+)?(?:just\s+)?(?:show|list|see|give|tell|what|which|where|how|break|display)\b/i;
const TOPICS = [
  ['sources', /\b(?:sources?|suppliers?|links?|where\b.*\b(?:prices?|get|from)|prices?\b.*\bfrom)\b/i],
  ['checks', /\b(?:double[- ]?check|things? to check|problems?|issues?|missing)\b/i],
  ['assumptions', /\b(?:assum\w*|included|excluded|scope)\b/i],
  ['materials', /\b(?:materials?|supplies|bill of materials|shopping list)\b/i],
  ['hours', /\b(?:hours|labou?r|tasks|work breakdown)\b/i],
];
export function showTopic(text) {
  const t = String(text).trim();
  const exact = Object.entries(QUOTE_BUBBLES).find(([, label]) => label.toLowerCase() === t.toLowerCase());
  if (exact) return exact[0];
  if (t.length > 90 || /\d/.test(t) || !ASKING.test(t) || /\b(?:why|cheaper|cost|price of|how much)\b/i.test(t)) return null;
  return TOPICS.find(([, pattern]) => pattern.test(t))?.[0] ?? null;
}
export const isRefresh = (text) => String(text).trim().toLowerCase() === REFRESH_BUBBLE.toLowerCase();

const host = (url) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; } };
const day = (iso) => (iso ? new Date(iso).toLocaleDateString('en-CA', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }) : '');
const unitPrice = (r) => (r.unitPrice !== null ? cad(r.unitPrice, 2) : r.allowance ? `about ${cad(r.allowance.low)}–${cad(r.allowance.high)}` : 'Needed');
const lineTotal = (r) => (r.lineTotal !== null ? cad(r.lineTotal, r.lineTotal < 100 ? 2 : 0) : r.estimatedLineLow != null ? `about ${cad(r.estimatedLineLow)}–${cad(r.estimatedLineHigh)}` : '—');
const range = (a, b) => (a === b ? hoursLabel(a) : `${Math.round(a * 10) / 10}–${hoursLabel(b)}`);
function origin(r) {
  if (r.priceOrigin === 'user') return 'Your price';
  if (r.priceOrigin === 'learned') return 'Your usual price';
  if (r.priceOrigin === 'supplier') return r.priceListDate ? `${r.supplier ?? 'Price list'} price list, ${r.priceListDate}` : r.supplier || host(r.productUrl) || 'Supplier';
  if (seenOnline(r)) return `Seen on ${host(r.productUrl) || 'a web page'}, not confirmed`;
  return r.allowance ? 'Estimate, no confirmed price' : 'No price yet';
}
const seenOnline = (r) => r.priceMethod === 'page excerpt';
// A page we read a number from stays one click away, confirmed or not.
const priceLink = (r) => ((r.priceOrigin === 'supplier' || seenOnline(r)) && r.productUrl ? { href: r.productUrl } : {});

const note = (value) => { const s = sentence(value); return s && s.length <= 110 ? `${s.charAt(0).toUpperCase()}${s.slice(1)}.` : ''; };
const plural = (n, unit) => { const u = String(unit); if (/^(each|piece|pieces)$/i.test(u)) return ''; if (Number(n) === 1 || /s$/i.test(u)) return ` ${u}`; if (/^box$/i.test(u)) return ' boxes'; if (/^(?:board|linear|square)\s+(?:foot|feet)$/i.test(u)) return ` ${u.replace(/foot|feet/i, 'ft')}`; if (/^(?:foot|feet)$/i.test(u)) return ' ft'; return ` ${u}s`; };
const qty = (r) => (r.quantity > 0 ? `${r.quantity}${plural(r.quantity, r.unit)}` : 'Amount to confirm');
function materialLine(r) {
  const name = `${shortName(r.item)}${r.matchStatus === 'alternative' ? ' (not included)' : ''}`;
  const cost = r.unitPrice !== null ? `${qty(r)} at ${unitPrice(r)} each, ${lineTotal(r)}` : r.allowance ? `${qty(r)}, about ${cad(r.allowance.low)}–${cad(r.allowance.high)} each` : `${qty(r)}. Price still needed`;
  const why = note(r.purpose);
  return { name, text: `${cost.replace(/\.$/, '')}.${why ? ` ${why}` : ''}` };
}
function materialGroups(q) {
  const priced = [], guess = [], aside = [];
  for (const r of q.materials) (r.matchStatus === 'alternative' ? aside : r.unitPrice !== null ? priced : guess).push(materialLine(r));
  return [{ title: 'Priced', items: priced }, { title: 'Still a guess', items: guess }, { title: 'Not in this price', items: aside }].filter((g) => g.items.length);
}
const LISTINGS = {
  // A table: every material with its amount, price each, line total and where the price comes from.
  materials: (q, s) => {
    const rank = (r) => (r.matchStatus === 'alternative' ? 2 : r.unitPrice !== null ? 0 : 1);
    const rows = [...q.materials].sort((a, b) => rank(a) - rank(b)).map((r) => {
      const why = note(r.purpose);
      const from = r.priceOrigin === 'supplier' && day(r.priceCheckedAt) ? `${origin(r)}, checked ${day(r.priceCheckedAt)}` : origin(r);
      return {
        cells: [`${shortName(r.item)}${r.matchStatus === 'alternative' ? ' (not included)' : ''}`, qty(r), unitPrice(r), lineTotal(r)],
        notes: [`Price: ${from.charAt(0).toLowerCase() === from.charAt(0) ? from : from.charAt(0).toUpperCase() + from.slice(1)}`, ...(why ? [why] : [])],
        ...priceLink(r),
      };
    });
    return {
      title: 'Materials',
      head: ['Material', 'Amount', 'Price each', 'Total'],
      rows,
      foot: (s.materials === null ? 'Some prices or amounts are still missing, so the materials total is not final.' : `Materials ${cad(s.materials)} + ${s.wastePercent}% waste ${cad(s.wasteAmount)}.`) + ' “About” means an estimate, not a store price.',
    };
  },
  hours: (q, s) => ({
    title: 'Work hours',
    groups: q.labor.length ? [{ title: 'The work', items: q.labor.map((r) => { const pay = s.rate === null ? '' : `, ${cad(((r.hoursLow + r.hoursHigh) / 2) * s.rate)}`; const why = note(r.basis); return { name: shortName(r.task), text: `${range(r.hoursLow, r.hoursHigh)}${pay}.${why ? ` ${why}` : ''}` }; }) }] : [],
    foot: q.labor.length ? `${hoursLabel(s.hours)} in total${s.rate === null ? '' : ` × ${cad(s.rate)}/h = ${cad(s.labor)}`}. Hours are for everyone together, not days on site.` : 'No work hours yet.',
  }),
  sources: (q) => ({
    title: 'Where the prices come from',
    groups: [{ title: 'Each price', items: q.materials.map((r) => ({ name: shortName(r.item), text: `${origin(r)}${r.priceOrigin === 'supplier' && day(r.priceCheckedAt) ? `, checked ${day(r.priceCheckedAt)}` : ''}.`, ...priceLink(r) })) }],
    foot: 'Hours come from similar work' + (q.calibration?.hoursFactor ? `, adjusted from ${q.calibration.hoursJobs} of your finished jobs.` : '. Record a finished job and I will adjust them.'),
  }),
  assumptions: (q) => {
    const items = [...(q.assumptions ?? []).map((a) => ({ name: '', text: `${sentence(a)}.` })), ...(q.fixedPrice ? [{ name: 'Included', text: `${sentence(q.fixedPrice.includes)}.` }, { name: 'Costs extra', text: `${sentence(q.fixedPrice.excludes)}.` }] : [])].filter((i) => i.text !== '.');
    return { title: 'What I assumed', groups: items.length ? [{ title: 'For this quote', items }] : [], foot: items.length ? '' : 'No assumptions are saved on this quote.' };
  },
  checks: (q) => {
    const groups = checkGroups(q);
    return { title: 'Worth a look', groups, foot: groups.length ? '' : 'Nothing stands out. Check the sizes on site before you send this.' };
  },
};
const INTRO = { materials: 'Here are the materials.', hours: 'Here are the hours.', sources: 'Here is where each price comes from.', assumptions: 'Here is what I assumed.', checks: 'Here is what I would look at.' };
const sentence = (value) => plainExplanation(value).replace(/\s+/g, ' ').trim().replace(/\.+$/, '');
const spoken = (problem, suggestion) => {
  const p = sentence(problem);
  const s = /^(?:confirm scope and update the draft|check|confirm)\b/i.test(sentence(suggestion)) ? '' : sentence(suggestion);
  if (!p) return s ? `${s}.` : '';
  if (!s || p.toLowerCase().includes(s.toLowerCase().slice(0, 28))) return `${p}.`;
  return `${p}. ${s.charAt(0).toUpperCase()}${s.slice(1)}.`;
};
const shortName = (item) => {
  const t = String(item).replace(/\s+/g, ' ').trim();
  const mm = t.match(/(\d+(?:\.\d+)?)\s*mm/i);
  if (mm && /plywood/i.test(t)) return `${mm[1]} mm plywood`;
  if (/screw/i.test(t)) return 'Screws';
  if (/adhesive|\bglue\b/i.test(t)) return 'Adhesive';
  if (/slide/i.test(t)) return 'Slides';
  const head = t.split(/[,—(]/)[0].trim();
  return (head.length > 42 ? head.slice(0, 40).replace(/\s+\S*$/, '') : head).replace(/\s+(?:and|for|of|the|with|to|in|on)$/i, '');
};
const count = (message) => message.match(/^(\d+)/)?.[1];
const FILL = {
  quantities: (m) => (count(m) ? `${count(m)} amounts are still a guess.` : 'Some amounts are still a guess.'),
  prices: () => 'Some store prices are missing or old.',
  labor: () => 'The hours are a guess until you compare them with a finished job.',
  'user-prices': () => 'Some prices were typed in and still need a store price.',
  destination: () => 'Add the postal code.',
  'supplier-scope': () => 'The supplier check is for an older list. Check it again.',
  delivery: () => 'Confirm freight or pickup with the supplier.',
  availability: () => 'Confirm the products can be delivered to the job.',
  tax: () => 'Confirm the tax rate.',
  'business-costs': () => 'Set the labour rate, overhead, waste, and profit.',
};
const BUILD = {
  scope: () => 'Say whether this is a new stair or new treads on the old one.',
  measurements: () => 'Confirm the width, the rise, how many risers, how many treads, and how deep each tread is.',
  layout: () => 'Confirm the layout and how many landings.',
  species: () => 'Confirm the wood: red oak, white oak, or something else.',
  'railing-scope': () => 'Say whether the railing is included.',
  'demolition-scope': () => 'Say whether taking out the old stair is included.',
  'structure-material': () => 'A new stair needs stringers, the boards that hold it up.',
  'structure-labor': () => 'Add the hours to build and fit the stair frame.',
  'railing-material': () => 'Railing work is included, but the railing parts are missing.',
  'railing-conflict': () => 'Railing is left out, but railing hours are still charged.',
  'demolition-labor': () => 'Add the hours to take the old stair out and haul it away.',
  'tread-count': () => 'The number of treads does not match.',
  'riser-count': () => 'The number of risers does not match.',
  'finish-schedule': () => 'The finish is one coat, but the hours say more than one.',
};
function checkGroups(q) {
  const said = new Set((q.checks ?? []).map((c) => sentence(c.problem).toLowerCase()));
  const seen = new Set();
  const keep = (text) => { const key = text.toLowerCase(); if (!text || seen.has(key)) return false; seen.add(key); return true; };
  const buy = [];
  for (const c of q.checks ?? []) {
    const text = spoken(c.problem, c.suggestion);
    if (!keep(text)) continue;
    const item = q.materials?.find((r) => r.id === c.rowId)?.item;
    buy.push({ name: item ? shortName(item) : '', text });
  }
  const fill = [];
  for (const issue of q.accuracy?.issues ?? []) {
    if (said.has(sentence(issue.message).toLowerCase())) continue;
    if (BUILD[issue.code]) { const text = BUILD[issue.code](); if (keep(text)) buy.push({ name: '', text }); continue; }
    const text = FILL[issue.code]?.(issue.message) ?? (sentence(issue.message) ? `${sentence(issue.message)}.` : '');
    if (keep(text)) fill.push({ name: '', text });
  }
  return [{ title: 'Before you buy', items: buy }, { title: 'Still to fill in', items: fill }].filter((g) => g.items.length);
}
export function listingReply(topic, q) {
  return { stage: 'explanation', text: INTRO[topic], listing: LISTINGS[topic](q, priceSummary(q, q.fixedPrice)), quote: null, questions: [], sources: [] };
}

// One plain sentence per thing that changed, then the new price.
const RATE_NAMES = { marginPercent: ['Profit', (v) => `${v}%`], wastePercent: ['Waste', (v) => `${v}%`], hourlyRate: ['Labour rate', (v) => `${cad(v)}/h`], overheadPerHour: ['Shop overhead', (v) => `${cad(v, 2)}/h`], overheadPercent: ['Shop overhead', (v) => `${v}%`] };
export function changeText(before, after, { route, revision, removed = [] }) {
  const parts = [];
  for (const [key, value] of Object.entries(route.settings ?? {})) if (RATE_NAMES[key] && value !== null) parts.push(`${RATE_NAMES[key][0]} is now ${RATE_NAMES[key][1](value)}.`);
  if (revision.totalWorkerHours) parts.push(`The whole job is now ${range(revision.totalWorkerHours.low, revision.totalWorkerHours.high)}.`);
  for (const edit of route.labor ?? []) parts.push(`${before.labor.find((r) => r.id === edit.rowId)?.task} is now ${range(edit.hoursLow, edit.hoursHigh)}.`);
  for (const edit of route.materials ?? []) {
    const old = before.materials.find((r) => r.id === edit.rowId);
    if (edit.unitPrice != null) parts.push(`${old.item} is now ${cad(edit.unitPrice, 2)} each.`);
    if (edit.quantity != null) parts.push(`${old.item} is now ${edit.quantity} ${old.unit}.`);
  }
  if (removed.length) parts.push(`Removed ${removed.join(', ')}.`);
  if (route.fixedPrice) parts.push(`The price before tax is fixed at ${cad(route.fixedPrice.amount)}.`);
  else if (before.fixedPrice) parts.push('The fixed price was cleared, so this is the calculated price.');
  if (route.procurement) parts.push('Updated the delivery and tax details.');
  const was = priceSummary(before, before.fixedPrice).amount, now = priceSummary(after, after.fixedPrice).amount;
  parts.push(now === null ? 'I can’t total it yet. Something is still missing.' : `Price before tax: ${cad(now)}${was !== null && was !== now ? ` (was ${cad(was)})` : ''}.`);
  return parts.join(' ');
}

export function whatIfText(before, after, settings) {
  const list = Object.entries(settings).filter(([key, value]) => RATE_NAMES[key] && value !== null).map(([key, value]) => `${RATE_NAMES[key][0].toLowerCase()} were ${RATE_NAMES[key][1](value)}`).join(' and ');
  const was = priceSummary(before, before.fixedPrice).amount, now = priceSummary(after, after.fixedPrice).amount;
  if (!list || now === null) return null;
  return `If ${list}, the price before tax would be ${cad(now)}${was !== null ? ` (it is ${cad(was)} now)` : ''}. Nothing has changed yet. Tell me to apply it and I will.`;
}
