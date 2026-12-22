// Presentation only: all costs and evidence decisions still come from the quote engine.
export function sourceUsage(source, quote) {
  const materials = (quote?.materials ?? []).filter(
    (r) => r.sourceId === source.id,
  );
  const labor = (quote?.labor ?? []).filter((r) => r.sourceId === source.id);
  return { materials, labor, used: !!(materials.length || labor.length) };
}
export function readableExcerpt(value) {
  const text = String(value ?? "")
    .replace(/\s+/g, " ")
    .trim();
  // Supplier JSON-LD belongs in the export, not in reading notes.
  return /[{}]|"(?:@type|priceCurrency|itemCondition|offers)"\s*:/.test(text)
    ? null
    : text || null;
}

// Simplify explanatory copy from saved quotes too. Never apply to supplier
// excerpts, exact product names, editable values or stored calculations.
export function plainExplanation(value) {
  return String(value ?? '')
    .replace(/\bAI CAD allowance\b/gi, 'AI price estimate in CAD')
    .replace(/\bAI planning allowance\b/gi, 'AI price estimate')
    .replace(/\bprovisional\b/gi, 'estimated')
    .replace(/\bcarcasses\b/gi, 'cabinet boxes')
    .replace(/\bcarcass\b/gi, 'cabinet box')
    .replace(/\bsubstrate\b/gi, 'underlying surface')
    .replace(/\bfurring strips?\b/gi, 'support strips')
    .replace(/\bprocurement\b/gi, 'buying materials')
    .replace(/\bprior to\b/gi, 'before')
    .replace(/\bin order to\b/gi, 'to')
    .replace(/\butilize\b/gi, 'use')
    .replace(/\bvalidate\b/gi, 'check')
    .replace(/\bverification\b/gi, 'checking')
    .replace(/\bnot yet confirmed\b/gi, 'not confirmed');
}

export function materialPriceNote(row) {
  if (row.priceOrigin === 'demo') return 'Sample price for this preview.';
  if (row.priceOrigin === 'learned') return `This is your usual price${row.learnedAt?', from your change on '+new Date(row.learnedAt).toLocaleDateString('en-CA',{month:'short',day:'numeric'}):''}${row.learnedOld?'. It is a few months old, so give it a quick check':''}. It has not been checked with a supplier.`;
  if (row.priceOrigin === 'user') return 'You entered this price. It has not been checked with a supplier.';
  if (row.stale) return 'This price is over a day old. Check it again before buying.';
  if (row.unitPrice != null) return 'Price found at a supplier. Check the store and pack size before buying.';
  if (row.allowance) return 'AI estimated this price. A supplier price is still needed.';
  return 'No confirmed price yet.';
}
