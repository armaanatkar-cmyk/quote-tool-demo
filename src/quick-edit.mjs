import { z } from 'zod';
import { UserError } from './errors.mjs';
import { chatActionSchema, CHAT_ACTION_INSTRUCTIONS, chatRevision, supportedChatAction } from './chat-actions.mjs';
import { applyRevision } from './revision.mjs';
import { rawDraft, settingsSchema, round } from './quote.mjs';
import { accuracySchema, assessAccuracy, FIXED_PRICE_BLOCKERS } from './accuracy.mjs';
import { quoteTable } from '../public/quote-table.js';
import { showTopic, listingReply, changeText, whatIfText } from './quote-chat.mjs';

const routeSchema = chatActionSchema.extend({
  reply: z.string().max(700).optional(),
  needsResearch: z.boolean().optional(),
  whatIf: settingsSchema.partial().strict().optional(),
});
const SYSTEM = CHAT_ACTION_INSTRUCTIONS + ' You see only the saved quote below. For action question, answer in reply when the quote itself answers it: one to three short plain sentences, using only numbers from the quote. Set needsResearch true when the answer needs supplier prices, new products, the drawing or the web. For "what if" questions about profit, waste or a rate, put the values in whatIf and leave reply empty; never put hypothetical values in settings.';

// What the router needs to see: the money table and every row id, nothing else.
function brief(chat, q, text) {
  const t = quoteTable(q);
  const { hourlyRate, overheadPerHour, overheadPercent, wastePercent, marginPercent, crewRates } = q.settings;
  return JSON.stringify({
    request: text,
    recent: chat.messages.filter((m) => m.text && !m.error).slice(-6).map((m) => ({ role: m.role, text: m.text.slice(0, 300) })),
    quote: {
      title: q.title,
      settings: { hourlyRate, overheadPerHour, overheadPercent, wastePercent, marginPercent, crewRates },
      priceBeforeTax: t.price,
      table: t.rows.map((r) => ({ [r.label]: r.amount, detail: r.detail })),
      materials: q.materials.map((r) => ({ rowId: r.id, item: r.item, unit: r.unit, quantity: r.quantity, unitPrice: r.unitPrice })),
      labor: q.labor.map((r) => ({ rowId: r.id, task: r.task, hoursLow: r.hoursLow, hoursHigh: r.hoursHigh })),
      assumptions: q.assumptions.slice(0, 8),
    },
  });
}

const explain = (text) => ({ stage: 'explanation', text, quote: null, questions: [], sources: [] });
const numeric = (r) => Boolean(r.settings || r.labor?.length || r.totalHours || r.materials?.length || r.removeMaterials?.length || r.fixedPrice || r.procurement);

/**
 * The fast path for a saved quote: questions about it, and rate, price, hours or quantity changes.
 * The money is recalculated by code from the saved prices, with no research and no rewrite, so it takes a moment.
 * Returns null when the message needs the full agent (a scope change, a refresh, new products).
 */
export async function quickEdit({ text, chat, base, generate, env }) {
  const q = base?.quote;
  if (!q || q.demo) return null;
  const topic = showTopic(text);
  if (topic) return listingReply(topic, q);
  let route;
  try {
    const parsed = routeSchema.safeParse(await generate(routeSchema, { maxOutputTokens: 900, system: SYSTEM, messages: [{ role: 'user', content: brief(chat, q, text) }] }));
    if (!parsed.success) return null;
    route = supportedChatAction(parsed.data, text, base);
  } catch {
    return null;
  }
  if (route.action === 'clarify') return explain(route.clarification || 'What would you like me to change?');

  const sources = await env.hydrate(base.sources ?? []);
  const now = Date.parse(base.createdAt) || Date.now();
  const build = (action) => {
    const { revision, removedMaterialNames } = chatRevision(chat, base, { ...action, recalculate: false }, text);
    const total = revision.totalWorkerHours;
    if (total) revision.labor = [];
    let draft = applyRevision(rawDraft(q), revision, q);
    if (total) draft = env.fit(draft, { hoursLow: total.low, hoursHigh: total.high, userSupplied: true });
    const accuracy = action.procurement ? accuracySchema.parse({ ...env.accuracyInput, procurement: { ...env.accuracyInput?.procurement, ...action.procurement } }) : env.accuracyInput;
    return { revision, removed: removedMaterialNames, accuracy, quote: env.calculate(draft, sources, revision.settings, revision.materials, { now, accuracy }) };
  };

  try {
    if (route.action === 'question') {
      const whatIf = route.whatIf && supportedChatAction({ action: 'quote', settings: route.whatIf }, text, base).settings;
      if (whatIf && Object.keys(whatIf).length) {
        const answer = whatIfText(q, build({ action: 'quote', settings: whatIf }).quote, whatIf);
        return answer ? explain(answer) : null;
      }
      return route.reply && !route.needsResearch ? explain(route.reply) : null;
    }
    const scopeChange = route.recalculate || route.materials?.some((p) => p.item || p.unit);
    if (!['quote', 'regenerate'].includes(route.action) || !numeric(route) || scopeChange) return null;
    // With WhatsApp review on, changed worker-hours go back for approval through the full flow.
    if (env.needsApproval && !q.reviewSkipped && (route.labor?.length || route.totalHours)) return null;

    const { revision, removed, accuracy, quote } = build(route);
    quote.checks = (q.checks ?? []).filter((c) => quote.materials.some((r) => r.id === c.rowId));
    for (const key of ['calibration', 'reviewSkipped', 'whatsappApproval']) if (q[key] !== undefined) quote[key] = q[key];
    if (revision.totalWorkerHours) quote.userWorkerHours = revision.totalWorkerHours;
    if (revision.fixedPrice) {
      if (assessAccuracy(quote).issues.some((i) => FIXED_PRICE_BLOCKERS.includes(i.code))) return explain('Please confirm the missing project details before choosing a fixed price.');
      quote.fixedPrice = { ...revision.fixedPrice, amount: round(revision.fixedPrice.amount), createdAt: new Date().toISOString() };
    }
    await env.learn(quote, revision);
    return { stage: 'quoted', text: changeText(q, quote, { route, revision, removed }), chatUpdated: true, quote, sources: base.sources ?? [], questions: [], researchErrors: [], check: base.check, ...(accuracy ? { confirmedAccuracyInput: accuracy } : {}) };
  } catch (error) {
    if (error.name === 'ZodError') return explain('Please check the number or rate you want to use.');
    if (error instanceof UserError || /^(?:Which|Please)\b/.test(error.message)) return explain(error.message);
    console.error('Quick edit failed, using the full flow:', error);
    return null;
  }
}
