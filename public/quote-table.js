import { priceSummary } from './price-summary.js';
import { crewSettings } from './crew-costs.js';

export const cad = (n, digits = 0) => new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD', minimumFractionDigits: digits, maximumFractionDigits: digits }).format(n);
export const hoursLabel = (n) => `${Math.round(n * 10) / 10} h`;

// The quick questions above the message box. Pressing one sends its label to the agent, which lists the answer in chat.
export const QUOTE_BUBBLES = {
  materials: 'Show the materials',
  hours: 'Show the hours',
  assumptions: 'What did you assume?',
  checks: 'What should I double-check?',
};
export const REFRESH_BUBBLE = 'Refresh the supplier prices';

// A price older than its allowed age is still used, but the person is told.
export const pricesOld = (q, now = Date.now()) => q.materials.some((r) => r.priceOrigin === 'supplier' && r.priceCheckedAt && now - Date.parse(r.priceCheckedAt) > (r.priceMaxAgeMs ?? 86400000));

/**
 * The quote as a short table: what the price is made of, in the order a carpenter thinks about it.
 * Profit is what is left of the price after every cost, so the rows always add up to the price shown.
 */
export function quoteTable(q, fixed = q.fixedPrice) {
  const s = priceSummary(q, fixed);
  const set = crewSettings(q.settings);
  const known = (n) => (Number.isFinite(n) ? n : null);
  const rows = [];
  const add = (label, detail, amount) => rows.push({ label, detail, amount: known(amount) });
  const overhead = s.overheadContribution;
  add('Labour', s.rate === null || !q.labor.length ? '' : `${hoursLabel(s.hours)} × ${cad(s.rate)}/h`, s.labor);
  add('Shop overhead', overhead === null ? 'Not set' : Object.hasOwn(set, 'overheadPercent') ? `${set.overheadPercent}% of labour and materials` : `${hoursLabel(s.hours)} × ${cad(set.overheadPerHour ?? 0, 2)}/h`, overhead);
  const items = q.materials.filter((r) => r.matchStatus !== 'alternative').length;
  add('Materials', `${items} item${items === 1 ? '' : 's'}`, s.materials);
  if (s.wastePercent) add('Waste', `${s.wastePercent}% of materials`, s.materials === null ? null : s.wasteAmount);
  if (s.materialTax) add('Material taxes paid', 'Tax on the materials you buy', s.materialTax);
  if (s.delivery) add('Delivery', 'Entered job cost', s.delivery);
  const costs = [s.labor, overhead, s.materials, s.wasteAmount, s.materialTax ?? 0, s.delivery];
  if (s.amount !== null && costs.every((n) => n !== null && Number.isFinite(n))) {
    const profit = s.amount - costs.reduce((a, b) => a + b, 0);
    const percent = Math.round((profit / s.amount) * 1000) / 10;
    add('Profit', `${percent}% of the price${s.fixed ? ' · your fixed price' : s.minimumApplied ? ' · raised to your weekly minimum' : ''}`, profit);
  } else add('Profit', q.settings.marginPercent == null ? 'Not set' : `${q.settings.marginPercent}% of the price`, null);
  return { rows, price: s.amount, tax: s.tax, taxLabel: s.policy.label, taxAssumed: Boolean(s.policy.assumed && s.policy.rate !== null), fixed: s.fixed };
}
