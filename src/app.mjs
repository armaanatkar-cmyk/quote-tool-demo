import {measuredReviewSchema,layoutEditsSchema} from "./measured-layout.mjs";
import {createApprovals,verifyKapsoSignature,renderApprovalImage,designContextHash,referencePhoto,interpretFeedback,approvalSnapshot} from "./approvals.mjs";
import { randomBytes, randomUUID } from "node:crypto";
import { z } from "zod";
import { seedIntake } from "./intake-facts.mjs";
import { accuracySchema, assessAccuracy, procurementFingerprint, FIXED_PRICE_BLOCKERS } from "./accuracy.mjs";
import { research } from "./research.mjs";
import { photosSchema } from "./photos.mjs";
import { revisionSchema, resolveRevision, revisionText } from "./revision.mjs";
import { learningOverview, correctionsFromConfirmation } from "./learning.mjs";
import { calculateQuote, settingsSchema, rawDraft } from "./quote.mjs";
import { answer, structured, editLayout } from "./agent.mjs";
import { previewLayoutEdit } from "./layout-edit.mjs";
import { printHtml } from "./print.mjs";
import { jobInputSchema, jobRecord, calibration } from "./history.mjs";
import { priceListSummary, priceListCandidates } from "./price-list.mjs";
import { refreshCatalog } from "./refresh.mjs";
import { createAuth } from "./auth.mjs";
import { listInquiries, syncIntakeInquiries, updateInquiry } from "./inquiries.mjs";
import { UserError } from "./errors.mjs";
export { UserError };

// Vercel rejects request bodies above 4.5 MB; three resized photos fit well below this.
const MAX_BODY = 4_400_000;
// A running estimate saves a heartbeat; one silent for this long was interrupted (crash, timeout or redeploy).
const STALE_MS = 90_000;
const HEARTBEAT_MS = 20_000;


const messageSchema = z.object({
  requestId: z.string().uuid().optional(),
  generateQuote: z.boolean().default(false),
  // Generate without the WhatsApp review, using the hours entered on the review card.
  skipApproval: z.object({ hoursLow: z.number().positive().max(10000), hoursHigh: z.number().positive().max(10000) }).strict().refine(h => h.hoursHigh >= h.hoursLow, 'High hours must be at least low hours.').optional(),
  layoutConfirmation:z.string().regex(/^[a-f0-9]{24}$/).optional(),
  layoutEdits:layoutEditsSchema.optional(),
  // The whole drawing, when the workshop added, removed or moved a piece. Size-only edits keep using layoutEdits.
  layoutReplacement:measuredReviewSchema.shape.layout.optional(),
  designContext:z.object({layoutId:z.string().regex(/^[a-f0-9]{24}$/),edits:layoutEditsSchema}).strict().optional(),
  revision: revisionSchema.optional(),
  proposedRevision: revisionSchema.optional(),
  photos: photosSchema,
  text: z.string().trim().min(1).max(6000),
  selection: z.array(z.object({ messageId: z.string(), rowId: z.string() })).max(40).default([]),
});
const profileSchema = z.object({ businessName: z.string().trim().max(80).default(""), preferredSuppliers: z.array(z.string().trim().min(1).max(120)).max(20).default([]), setupDismissed: z.boolean().default(false), taxDefaults: accuracySchema.shape.procurement.unwrap().pick({bcTaxMode:true,gstRegistration:true,materialPricesIncludePst:true,taxPercent:true,taxConfirmed:true}).optional() }).strict();

const fail = (message, status) => { throw new UserError(message, status); };

async function readRaw(req) {
  const chunks = [];
  let length = 0;
  for await (const chunk of req) {
    length += chunk.length;
    if (length > MAX_BODY) fail("Request too large. Use up to three resized photos.", 413);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}
async function readJson(req){
  const raw=await readRaw(req);
  try { return JSON.parse(raw.toString("utf8") || "{}"); }
  catch { fail("Invalid request."); }
}

/**
 * Request handler shared by the local Node server and the Vercel function.
 * `store` may be a store or a promise for one (opened once per server instance).
 * `background` keeps work alive after a response (Vercel's waitUntil); locally a promise simply runs.
 */
export function createHandler({ store: storeSource, agent = answer, generate = structured, layoutEditor = editLayout, background = (p) => p, auth = createAuth(), collector, kapso } = {}) {
  // The store may be a store, a promise, or a function that opens one. A failed open is not kept:
  // the next request tries again instead of the instance answering 500 until it is recycled.
  let opening;
  const openStore = () => (opening ??= Promise.resolve(typeof storeSource === "function" ? storeSource() : storeSource)
    .catch((error) => { if (typeof storeSource === "function") opening = undefined; throw error; }));
  const busy = new Set();
  let store, approvals;

  const withFixedPrices = async (chat) => {
    const prices = await store.fixedPrices(chat.id);
    const confirmations = await store.quoteConfirmations(chat.id);
    return { ...chat, messages: chat.messages.map((m) => (m.quote ? { ...m, quote: { ...m.quote, confirmation: confirmations.get(m.id) ?? null, accuracy: assessAccuracy(m.quote), fixedPrice: prices.get(m.id) ?? null } } : m)) };
  };
  const accuracyInput = async (chat) => {
    const saved = await store.estimateContext(chat.id);
    if (saved) return accuracySchema.parse(saved);
    const input = accuracySchema.parse({});
    const seeded = seedIntake(input, chat.messages ?? []);
    return accuracySchema.safeParse(seeded).success ? accuracySchema.parse(seeded) : input;
  };
  const isRunning = async (chatId) => busy.has(chatId) || Boolean(await pendingRequest(chatId));
  // Claims a chat for one operation. The last check and the claim run with no await between them,
  // so two requests arriving together cannot both get through.
  const reserve = async (chatId, limit = Infinity) => {
    if (busy.has(chatId) || (await pendingRequest(chatId)) || busy.has(chatId) || busy.size >= limit) return false;
    busy.add(chatId);
    return true;
  };

  // One abort controller per running estimate so the Stop button can end it.
  const stoppers = new Map();
  const runEstimate = async (job, emit = () => {}) => {
    busy.add(job.chatId);
    const stopper = new AbortController();
    stoppers.set(job.id, stopper);
    const stopped = new Promise((_, reject) => stopper.signal.addEventListener("abort", () => reject(Object.assign(new Error("Stopped."), { name: "AbortError" })), { once: true }));
    stopped.catch(() => {});
    const heartbeat = setInterval(() => store.touchRequest(job.id).catch(() => {}), HEARTBEAT_MS);
    try {
      await store.startRequest(job.id);
      const input = JSON.parse(job.data);
      // The model calls already in flight finish on their own; their result is dropped once stopped.
      const working = agent({ ...input, store, signal: stopper.signal, onProgress: (status) => { if (!stopper.signal.aborted) emit({ type: "status", status }); } });
      working.catch(() => {});
      const result = await Promise.race([working, stopped]);
      const { revision, proposed } = input;
      const statements = [];
      if (result.confirmedAccuracyInput) statements.push(store.estimateContextStatement(job.chatId, accuracySchema.parse(result.confirmedAccuracyInput)));
      if(result.confirmedAccuracyInput)result.designContextHash=designContextHash(accuracySchema.parse(result.confirmedAccuracyInput));
      delete result.confirmedAccuracyInput;
      const write = store.messageWrite(job.chatId, { role: "assistant", ...result,
        ...(!revision && proposed && ["ready", "clarify"].includes(result.stage) ? { proposedRevision: proposed } : {}) });
      if(result.quote?.fixedPrice)statements.push(store.fixedPriceStatement(write.message.id,job.chatId,{...result.quote.fixedPrice,messageId:write.message.id}));
      // Save the reply and its completion marker together so a retry can never create a second reply.
      await store.db.batch([...statements, ...write.statements, store.requestStatement(job.id, "completed", { messageId: write.message.id })]);
      emit({ type: "message", message: write.message });
    } catch (error) {
      if (error?.name === "AbortError") {
        // Stopped by the user: keep their message, add no error reply.
        await store.db.batch([store.requestStatement(job.id, "failed", { error: "Stopped." })]).catch((e) => console.error("Could not save stop:", e));
        emit({ type: "error", error: "Stopped." });
        return;
      }
      console.error(`Estimate ${job.id} failed:`, error);
      const text = "I couldn’t finish this estimate. Your conversation is saved. Please try again.";
      const write = store.messageWrite(job.chatId, { role: "assistant", text, error: true });
      await store.db.batch([...write.statements, store.requestStatement(job.id, "failed", { error: text })]).catch((e) => console.error("Could not save failure:", e));
      emit({ type: "error", error: text });
    } finally {
      clearInterval(heartbeat);
      stoppers.delete(job.id);
      busy.delete(job.chatId);
    }
  };

  // Resumes an interrupted estimate once; a second interruption is reported to the user.
  const recoverIfStale = async (job, force = false) => {
    if (!job || !["queued", "running"].includes(job.state) || busy.has(job.chatId)) return job;
    if (!force && Date.now() - Date.parse(job.updatedAt ?? 0) < STALE_MS) return job;
    if (job.attempts >= 2) {
      const text = "This estimate was interrupted again. Please try generating it again.";
      const write = store.messageWrite(job.chatId, { role: "assistant", text, error: true });
      await store.db.batch([...write.statements, store.requestStatement(job.id, "failed", { error: text })]);
      return { ...job, state: "failed", error: text };
    }
    if (!(await store.claimStaleRequest(job.id, job.updatedAt))) return job;
    console.log(`Recovering interrupted estimate ${job.id}`);
    background(runEstimate(job));
    return { ...job, state: "running" };
  };
  const pendingRequest = async (chatId) => {
    const job = await recoverIfStale(await store.pendingRequest(chatId));
    return job && ["queued", "running"].includes(job.state) ? { id: job.id, state: job.state } : null;
  };

  const routes = async (req, res, url, json) => {
    const path = url.pathname;
    if(path==='/api/webhooks/kapso' && req.method==='POST'){
      const raw=await readRaw(req);
      if(!verifyKapsoSignature(raw,req.headers['x-webhook-signature'],process.env.KAPSO_WEBHOOK_SECRET))return json({error:'Invalid signature'},401);
      let payload;try{payload=JSON.parse(raw.toString('utf8'));}catch{return json({error:'Invalid JSON'},400);}
      const event=req.headers['x-webhook-event'];
      if(['whatsapp.message.received','whatsapp.message.failed'].includes(event)){
        for(const item of (payload.batch===true && Array.isArray(payload.data)?payload.data:[payload]))await approvals.receive({...item,failure:event==='whatsapp.message.failed'});
      }
      return json({ok:true});
    }
    if(path==='/api/whatsapp' && req.method==='GET'){
      if(!auth.check(req))return json({error:'Please sign in.'},401);
      return json({enabled:approvals.config.enabled,testing:approvals.config.testing,name:approvals.config.name,recipient:approvals.config.recipient,phoneId:approvals.config.phoneId});
    }
    const method = req.method;

    if (path === "/api/session") {
      if (method === "POST") return auth.login(req, res, await readJson(req));
      if (method === "DELETE") return auth.logout(req, res);
      if (method === "GET") return json({ authenticated: auth.check(req), required: auth.required });
    }
    if (path === "/api/health" && method === "GET") {
      await store.db.get("SELECT 1 ok");
      return json({ ok: true });
    }
    if (path === "/api/cron/refresh" && method === "GET") {
      if (!auth.cronAllowed(req)) return json({ error: "Not allowed" }, 401);
      return json(await refreshCatalog({ store, ...(collector ? { collector } : {}) }));
    }
    // The capability token grants access only to this design snapshot, never workspace data.
    const shareMatch = path.match(/^\/api\/design-shares\/([a-f0-9]{48})$/);
    if (method === "GET" && shareMatch) {
      const layout = await store.designShare(shareMatch[1]);
      return layout ? json({layout}) : json({error:"This design link is unavailable."},404);
    }
    if (!auth.check(req)) return json({ error: "Please sign in.", signIn: true }, 401);
    if (path === "/api/inquiries" && method === "GET") {
      let warning;
      try { await syncIntakeInquiries(store.db); }
      catch (error) { warning = error instanceof Error ? error.message : "Intake could not be reached."; console.error("Intake sync failed:", warning); }
      return json({ inquiries: await listInquiries(store.db), ...(warning ? { warning } : {}) });
    }
    const inquiryMatch = path.match(/^\/api\/inquiries\/([A-Za-z0-9_-]+)$/);
    if (inquiryMatch && method === "PATCH") {
      const patch = z.object({ isRead: z.boolean().optional(), isStarred: z.boolean().optional(), status: z.enum(["inbox", "archive"]).optional() }).strict().refine((value) => Object.keys(value).length > 0).parse(await readJson(req));
      if (!(await updateInquiry(store.db, inquiryMatch[1], patch))) return json({ error: "Inquiry not found" }, 404);
      return json({ ok: true });
    }
    if (path === "/api/design-shares" && method === "POST") {
      const {layout} = z.object({layout:measuredReviewSchema.shape.layout}).strict().parse(await readJson(req));
      const token = randomBytes(24).toString("hex");
      await store.saveDesignShare(token, layout);
      return json({path:`/view.html#${token}`},201);
    }


    const requestMatch = path.match(/^\/api\/estimate-requests\/([^/]+)$/);
    if (method === "GET" && requestMatch) {
      const job = await recoverIfStale(await store.request(requestMatch[1]));
      if (!job) return json({ error: "Estimate request not found" }, 404);
      const { id, chatId, state, messageId, error } = job;
      return json({ id, chatId, state, messageId: messageId ?? null, error: error ?? null });
    }

    const stopMatch = path.match(/^\/api\/estimate-requests\/([^/]+)\/stop$/);
    if (method === "POST" && stopMatch) {
      const running = stoppers.get(stopMatch[1]);
      if (running) { running.abort(); return json({ stopped: true }); }
      // Not running in this process (for example it was interrupted): close it so the chat is not stuck.
      const job = await store.request(stopMatch[1]);
      if (job && ["queued", "running"].includes(job.state)) await store.db.batch([store.requestStatement(job.id, "failed", { error: "Stopped." })]);
      return json({ stopped: Boolean(job) });
    }

    const printMatch = path.match(/^\/print\/([^/]+)\/([^/]+)$/);
    if (method === "GET" && printMatch) {
      const chat = await store.chat(printMatch[1]);
      const message = chat?.messages.find((m) => m.id === printMatch[2] && m.quote);
      if (!message) return json({ error: "Quote not found" }, 404);
      const nonce = randomBytes(16).toString("base64");
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": `default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'` });
      res.end(printHtml({ quote: { ...message.quote, fixedPrice: await store.fixedPrice(message.id) }, messageId: message.id, profile: await store.profile(), autoPrint: url.searchParams.get("print") === "1", nonce }));
      return;
    }

    if (path === "/api/profile") {
      if (method === "GET") return json(await store.profile());
      if (method === "PUT") { const p = profileSchema.parse(await readJson(req)); await store.saveProfile(p); return json(p); }
    }
    if (path === "/api/settings") {
      if (method === "GET") return json(await store.settings());
      if (method === "PUT") { const s = settingsSchema.parse(await readJson(req)); await store.saveSettings(s); return json(s); }
    }
    // What the app has learned from the owner's own hour and price changes: view, pause, forget, or switch off.
    if (path === "/api/learning") {
      const overview = async () => learningOverview(await store.corrections(), await store.learningEnabled());
      if (method === "GET") return json(await overview());
      if (method === "PUT") { const { enabled } = z.object({ enabled: z.boolean() }).strict().parse(await readJson(req)); await store.saveLearningEnabled(enabled); return json(await overview()); }
      if (method === "DELETE") { await store.clearCorrections(); return json(await overview()); }
    }
    const learningRow = path.match(/^\/api\/learning\/([^/]+)$/);
    if (learningRow) {
      const id = decodeURIComponent(learningRow[1]);
      if (method === "PATCH") { const { paused } = z.object({ paused: z.boolean() }).strict().parse(await readJson(req)); if (!(await store.setCorrectionPaused(id, paused))) return json({ error: "That item is already gone." }, 404); }
      else if (method === "DELETE") await store.deleteCorrection(id);
      else return json({ error: "Not found" }, 404);
      return json(learningOverview(await store.corrections(), await store.learningEnabled()));
    }
    if (method === "GET" && path === "/api/jobs") { const jobs = await store.jobs(); return json({ jobs, calibration: calibration(jobs) }); }
    const jobDelete = path.match(/^\/api\/jobs\/([^/]+)$/);
    if (method === "DELETE" && jobDelete) { await store.deleteJob(jobDelete[1]); const jobs = await store.jobs(); return json({ jobs, calibration: calibration(jobs) }); }

    if (method === "GET" && path === "/api/catalog") {
      const q = (url.searchParams.get("q") ?? "").slice(0, 260);
      return json({ stats: await store.materialStats(), stores: await store.stores(), refresh: await store.refreshStatus(), priceList: priceListSummary(), ...(q ? { candidates: [...priceListCandidates(q), ...(await store.findMaterials(q, { includeStale: true }))] } : {}) });
    }
    if (method === "POST" && path === "/api/catalog/refresh") {
      if (busy.has("refresh")) return json({ error: "Prices are already refreshing." }, 409);
      busy.add("refresh");
      background(refreshCatalog({ store, ...(collector ? { collector } : {}) }).catch((e) => console.error("Price refresh failed:", e)).finally(() => busy.delete("refresh")));
      return json({ started: true });
    }
    if (method === "POST" && path === "/api/catalog/lookup") {
      if (busy.size >= 3 || busy.has("catalog")) return json({ error: "A material lookup is already running. Please wait." }, 409);
      const { item } = z.object({ item: z.string().trim().min(2).max(160) }).strict().parse(await readJson(req));
      busy.add("catalog");
      try {
        const result = await research({ queries: [], urls: [], materials: [{ item, query: item + " price CAD Canada" }] }, store, collector);
        return json({ candidates: [...priceListCandidates(item), ...(await store.findMaterials(item))], errors: result.errors, stats: await store.materialStats() });
      } finally { busy.delete("catalog"); }
    }

    if (method === "GET" && path === "/api/chats") return json(await store.chats());
    if (method === "POST" && path === "/api/chats") {
      const chat=await store.createChat(), defaults=(await store.profile()).taxDefaults;
      if(defaults)await store.db.batch([store.estimateContextStatement(chat.id,accuracySchema.parse({procurement:defaults}))]);
      return json(chat,201);
    }

    const match = path.match(/^\/api\/chats\/([^/]+)(\/messages|\/restore|\/jobs|\/accuracy|\/fixed-price|\/tax-preview|\/confirm-quote|\/approval|\/approval-preview|\/approval-image|\/layout-edit)?$/);
    if (!match) return json({ error: "Not found" }, 404);
    const id = match[1], action = match[2];
    let chat = await store.chat(id);
    if (!chat) return json({ error: "Conversation not found" }, 404);
    if(approvals.config.enabled && method==='POST' && action==='/restore')return json({error:'Design changes need a fresh WhatsApp approval. Describe the changes in chat, then review and resend the design.'},409);
    if(action==='/approval' && method==='GET'){
      await approvals.refresh();return json({approval:await approvals.status(chat)});
    }
    if(action==='/approval' && method==='POST'){
      if(await isRunning(id))return json({error:'Wait for the current response.'},409);
      const data=z.object({messageId:z.string(),hoursLow:z.number(),hoursHigh:z.number(),requestId:z.string().uuid(),reviewed:z.literal(true)}).strict().parse(await readJson(req));
      const current=chat.messages.findLast(m=>m.role==='assistant'&&!m.error);
      if(current?.id!==data.messageId)return json({error:'Review the latest design before sending.'},409);
      return json({approval:await approvals.create(chat,current,data.hoursLow,data.hoursHigh,data.requestId)});
    }
    if(action==='/approval-preview' && method==='GET'){
      const current=chat.messages.findLast(m=>m.role==='assistant'&&!m.error);
      if(current?.stage!=='ready'||(current.measurementLayout&&!current.measurementLayout.confirmed))return json({error:'Confirm the current design first.'},409);
      const image=await renderApprovalImage({review:current.measurementLayout??null,photo:referencePhoto(chat),scope:current.summary});
      res.writeHead(200,{'Content-Type':'image/png','Cache-Control':'no-store'});res.end(image);return;
    }
    if(action==='/approval-image' && method==='GET'){
      const row=await store.db.get('SELECT image FROM design_approvals WHERE chatId=? AND id=?',id,url.searchParams.get('version'));if(!row)return json({error:'Approval not found'},404);
      res.writeHead(200,{'Content-Type':'image/png','Cache-Control':'no-store'});res.end(Buffer.from(row.image,'base64'));return;
    }

    const latestQuote = () => chat.messages.findLast((m) => m.quote);

    if (method === "GET" && !action) return json({ ...(await withFixedPrices(chat)), pendingRequest: await pendingRequest(id) });

    if (action === "/accuracy") {
      if (method === "GET") return json(await accuracyInput(chat));
      if (method === "PUT") {
        if (await isRunning(id)) return json({ error: "Wait for the estimate to finish before changing its inputs." }, 409);
        const input = accuracySchema.parse(await readJson(req));
        const quote = latestQuote()?.quote;
        input.procurement.verifiedFor = quote ? procurementFingerprint(quote.materials) : "";
        await store.db.batch([store.estimateContextStatement(id, input)]);
        return json(input);
      }
    }

    if (method === "POST" && action === "/tax-preview") {
      if (await isRunning(id)) return json({ error: "Wait for the estimate to finish." }, 409);
      const { messageId } = z.object({ messageId: z.string() }).strict().parse(await readJson(req));
      const previous = latestQuote();
      if (!previous || previous.id !== messageId || previous.quote.demo) return json({ error: "Use the latest real quote." }, 409);
      const quote = { ...previous.quote, accuracyInput: await accuracyInput(chat) };
      quote.accuracy = assessAccuracy(quote);
      const write = store.messageWrite(id, { role: "assistant", stage: "quoted", text: "Tax updated.", quote, sources: previous.sources ?? [], check: previous.check });
      const fixed = await store.fixedPrice(messageId);
      await store.db.batch([...write.statements, fixed && store.fixedPriceStatement(write.message.id, id, { ...fixed, messageId: write.message.id })]);
      return json(await withFixedPrices(await store.chat(id)));
    }

    if (method === "PUT" && action === "/fixed-price") {
      if (await isRunning(id)) return json({ error: "Wait for the quote to finish." }, 409);
      const input = z.object({ messageId: z.string(), amount: z.number().finite().positive().max(1e8), includes: z.string().trim().min(3).max(1000), excludes: z.string().trim().min(3).max(1000), reviewed: z.literal(true) }).strict().parse(await readJson(req));
      const message = latestQuote();
      if (!message || message.id !== input.messageId || message.quote.demo) return json({ error: "Use the latest real quote." }, 409);
      if (assessAccuracy(message.quote).issues.some((i) => FIXED_PRICE_BLOCKERS.includes(i.code))) return json({ error: "Confirm the project details and include the missing work before setting a fixed price." }, 400);
      const value = { ...input, amount: Math.round(input.amount * 100) / 100, createdAt: new Date().toISOString() };
      await store.db.batch([store.fixedPriceStatement(input.messageId, id, value)]);
      return json(value);
    }

    if (method === "POST" && action === "/confirm-quote") {
      if (await isRunning(id)) return json({error: "Wait for the quote to finish."}, 409);
      const {messageId} = z.object({messageId: z.string()}).strict().parse(await readJson(req));
      const message = latestQuote();
      if (!message || message.id !== messageId || message.quote.demo) return json({error: "Use the latest real quote."}, 409);
      const existing = (await store.quoteConfirmations(id)).get(messageId);
      if (!existing) {
        const enabled = await store.learningEnabled();
        const corrections = enabled ? correctionsFromConfirmation({chat, quote: message.quote, corrections: await store.corrections()}) : [];
        await store.db.batch([
          ...store.correctionStatements(corrections),
          store.confirmationStatement(messageId, id, {confirmedAt: new Date().toISOString(), learningEnabled: enabled, quote: message.quote}),
        ]);
      }
      return json(await withFixedPrices(await store.chat(id)));
    }

    if (method === "POST" && action === "/jobs") {
      const input = jobInputSchema.parse(await readJson(req));
      const message = chat.messages.find((m) => m.id === input.messageId && m.quote && !m.quote.demo);
      if (!message) fail("Choose a real quote to record.");
      const job = await store.saveJob(jobRecord(id, message, input));
      const jobs = await store.jobs();
      return json({ job, jobs, calibration: calibration(jobs) });
    }

    if (method === "POST" && action === "/restore") {
      const { messageId, currentId } = z.object({ messageId: z.string(), currentId: z.string() }).strict().parse(await readJson(req));
      if (!(await reserve(id))) return json({ error: "Wait for the current estimate to finish." }, 409);
      try {
        // Read the chat again now that nothing else can change it.
        chat = await store.chat(id);
        const latest = latestQuote();
        const old = chat.messages.find((m) => m.id === messageId && m.quote);
        if (!old || latest?.id !== currentId || old.id === latest.id) fail("This quote has changed. Reload before restoring.");
        const restored = calculateQuote(rawDraft(old.quote), await store.hydrateSources(old.sources ?? []), old.quote.settings, old.quote.materials.filter((r) => ["user", "learned"].includes(r.priceOrigin)).map((r) => ({ ...r, learned: r.priceOrigin === "learned", old: r.learnedOld })));
        await store.append(id, { ...old, quote: restored, text: "Back to your previous quote. The prices are from when it was saved, so give them a quick check.", restoredFrom: old.id });
        return json(await withFixedPrices(await store.chat(id)));
      } finally { busy.delete(id); }
    }

    if (method === "POST" && action === "/layout-edit") {
      const data = z.object({
        layout: measuredReviewSchema.shape.layout,
        text: z.string().trim().min(1).max(600),
        selected: z.array(z.string().trim().min(1).max(100)).max(8).default([]),
        photos: photosSchema,
      }).strict().parse(await readJson(req));
      if (!(await reserve(id))) return json({ error: "Wait for the current response." }, 409);
      try {
        return json(await previewLayoutEdit({ layout: data.layout, text: data.text, selected: data.selected, photos: data.photos, edit: (layout, request, photos) => layoutEditor(layout, request, null, generate, photos) }));
      } finally { busy.delete(id); }
    }

    if (method === "POST" && action === "/messages") return sendMessage(req, res, chat, json);
    return json({ error: "Not found" }, 404);
  };

  const sendMessage = async (req, res, chat, json) => {
    const id = chat.id;
    const data = messageSchema.parse(await readJson(req));
    if (data.requestId) {
      const existing = await store.request(data.requestId);
      if (existing) {
        if (existing.chatId !== id) return json({ error: "Request belongs to another conversation" }, 409);
        const { chatId, state, messageId, error } = await recoverIfStale(existing);
        return json({ request: { id: existing.id, chatId, state, messageId: messageId ?? null, error: error ?? null } });
      }
    }
    if (!(await reserve(id, 3))) return json({ error: "An estimate is already running. Please wait." }, 409);
    // runEstimate releases the claim; anything that ends before it starts releases it here.
    let handedOff = false;
    try {
      // The chat may have changed while this request was being read.
      chat = await store.chat(id);
      if (data.photos.length && data.generateQuote) fail("Confirm the photo details before generating a quote.");
      const last = chat.messages.findLast((m) => m.role === "assistant" && !m.error);
      const proposed = data.photos.length ? null : data.proposedRevision ? resolveRevision(chat, data.proposedRevision) : ["ready", "clarify"].includes(last?.stage) ? last.proposedRevision : null;
      const confirmedProposal = data.generateQuote && last?.stage === "ready" && proposed ? { ...proposed, details: proposed.details + "\nConfirmed current project: " + (last.summary ?? "") } : null;
      const revision = data.revision || confirmedProposal ? resolveRevision(chat, data.revision ?? confirmedProposal) : null;
      if (data.proposedRevision) data.text += "\nEntered corrections to review (not yet confirmed for pricing):\n" + revisionText(proposed);
      if (revision) { data.generateQuote = true; data.text = revisionText(revision); }
      if (!revision && data.generateQuote && last?.stage !== "ready") fail("Confirm your project details first.");
      // Editing a priced quote keeps the approval of the ready step it came from (the quote message itself is never what was approved).
      const approvalTarget=revision&&last?.stage==='quoted'?chat.messages.findLast(m=>m.role==='assistant'&&!m.error&&m.stage==='ready'):last;
      // A quote made with the review skipped stays unreviewed when edited: no approval is asked for or bound.
      const skippedBefore=Boolean(revision&&last?.stage==='quoted'&&last.quote?.reviewSkipped);
      if(data.skipApproval&&(!data.generateQuote||revision||last?.stage!=='ready'))fail('Skip the WhatsApp review from the ready step only.');
      const approvedSnapshot=data.skipApproval?{...approvalSnapshot(last,data.skipApproval.hoursLow,data.skipApproval.hoursHigh,await store.estimateContext(chat.id)).snapshot,skipped:true}
        :data.generateQuote&&!skippedBefore?await approvals.requireApproval(chat,approvalTarget):null;
      const selected = data.selection.map((ref) => {
        const message = chat.messages.find((m) => m.id === ref.messageId);
        const row = [...(message?.quote?.labor ?? []), ...(message?.quote?.materials ?? [])].find((r) => r.id === ref.rowId);
        if (!row) fail("Selected quote row no longer exists. Select it again.");
        return { quoteTitle: message.quote.title, ...row };
      });
      const requestId = data.requestId ?? randomUUID();
      const input = { text: data.text, chatQuoteNeedsApproval:approvals.config.enabled, designContext:data.designContext, approvedSnapshot, layoutConfirmation:data.layoutConfirmation, layoutEdits:data.layoutConfirmation&&!data.layoutReplacement?data.layoutEdits:undefined, layoutReplacement:data.layoutConfirmation?data.layoutReplacement:undefined, photos: data.photos, generateQuote: data.generateQuote, chat:await withFixedPrices(chat), selected, revision, proposed, accuracyInput: await accuracyInput(chat), settings: revision?.settings ?? (await store.settings()) };
      const userMessage = store.messageWrite(id, { role: "user", text: data.text, photos: data.photos, selected, generateQuote: data.generateQuote, ...(data.skipApproval ? { skipApproval: data.skipApproval } : {}), ...(revision ? { revision } : {}) });
      const job = { id: requestId, chatId: id, data: JSON.stringify(input) };
      await store.db.batch([...userMessage.statements, !chat.messages.length && store.titleStatement(id, data.text), store.newRequestStatement(job)]);

      res.writeHead(200, { "Content-Type": "application/x-ndjson", "Cache-Control": "no-cache", "X-Accel-Buffering": "no" });
      const emit = (value) => { if (!res.destroyed && !res.writableEnded) res.write(JSON.stringify(value) + "\n"); };
      emit({ type: "request", requestId });
      // Keep the stream alive; supplier lookups can take more than a minute.
      const heartbeat = setInterval(() => emit({ type: "heartbeat" }), 10000);
      // The estimate keeps running if the browser disconnects; the page reconnects by request id.
      const work = runEstimate(job, emit);
      handedOff = true;
      background(work);
      try { await work; } finally { clearInterval(heartbeat); res.end(); }
    } finally { if (!handedOff) busy.delete(id); }
  };

  async function handler(req, res) {
    const json = (value, status = 200) => {
      if (res.headersSent) { res.end(); return; }
      res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
      res.end(JSON.stringify(value));
    };
    try {
      const url = new URL(req.url, "http://localhost");
      // Reject cross-site writes. Same-origin requests send an Origin matching this host (http or https).
      const origin = req.headers.origin;
      if (origin && !["GET", "HEAD", "OPTIONS"].includes(req.method)) {
        let originHost = "";
        try { originHost = new URL(origin).host; } catch {}
        if (originHost !== req.headers.host) return json({ error: "Origin not allowed" }, 403);
      }
      if (!auth.configured) return json({ error: "This app is not set up yet: add APP_PASSWORD in the hosting settings." }, 503);
      store ??= await openStore();
      approvals ??= createApprovals({store,interpret:(snapshot,text)=>interpretFeedback(snapshot,text,generate),...(kapso?{client:kapso}:{})});
      await routes(req, res, url, json);
    } catch (error) {
      if (error instanceof z.ZodError) return json({ error: "Invalid input. Check the values and try again." }, 400);
      if (error instanceof UserError) return json({ error: error.message }, error.status);
      console.error("Request failed:", req.method, req.url, error);
      json({ error: "Something went wrong. Please try again." }, 500);
    }
  }
  // Local server start: resume estimates interrupted by a restart without waiting for the page to ask.
  handler.recoverInterrupted = async () => {
    store ??= await openStore();
    for (const job of await store.db.all("SELECT * FROM estimate_requests WHERE state IN ('queued','running') ORDER BY rowid")) await recoverIfStale(job, true);
  };
  return handler;
}
