import {approvalSchema} from "./approvals.mjs";
import { createMaterialStore, materialSchema } from "./material-store.mjs";
import { openDatabase } from "./db.mjs";
import { randomUUID } from "node:crypto";
import { emptySettings } from "./quote.mjs";

export const schema = `
CREATE TABLE IF NOT EXISTS design_shares(token TEXT PRIMARY KEY,data TEXT NOT NULL,createdAt TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS chats(id TEXT PRIMARY KEY,title TEXT NOT NULL,createdAt TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS messages(id TEXT PRIMARY KEY,chatId TEXT NOT NULL,data TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS messages_chat ON messages(chatId);
CREATE TABLE IF NOT EXISTS sources(id TEXT PRIMARY KEY,url TEXT UNIQUE NOT NULL,data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS config(id INTEGER PRIMARY KEY,data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS source_snapshots(key TEXT PRIMARY KEY,data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY,chatId TEXT NOT NULL,messageId TEXT NOT NULL,createdAt TEXT NOT NULL,data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS quote_confirmations(messageId TEXT PRIMARY KEY,chatId TEXT NOT NULL,data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS fixed_prices(messageId TEXT PRIMARY KEY,chatId TEXT NOT NULL,data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS estimate_context(chatId TEXT PRIMARY KEY,data TEXT NOT NULL);
-- What the owner taught the app by changing hours or material prices: one row per job and thing changed.
CREATE TABLE IF NOT EXISTS corrections(id TEXT PRIMARY KEY,chatId TEXT NOT NULL,kind TEXT NOT NULL,updatedAt TEXT NOT NULL,data TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS corrections_chat ON corrections(chatId);
CREATE TABLE IF NOT EXISTS estimate_requests(id TEXT PRIMARY KEY,chatId TEXT NOT NULL,state TEXT NOT NULL,attempts INTEGER NOT NULL DEFAULT 0,data TEXT NOT NULL,messageId TEXT,error TEXT,updatedAt TEXT);
CREATE INDEX IF NOT EXISTS estimate_requests_chat ON estimate_requests(chatId,state);
-- Each uploaded photo is its own row so a message stays far below the 2 MB row limit of hosted databases.
CREATE TABLE IF NOT EXISTS photo_blobs(id TEXT PRIMARY KEY,data TEXT NOT NULL);
-- Imported inquiries. Intake content refreshes in place; read, star and archive stay local.
CREATE TABLE IF NOT EXISTS inquiries(id TEXT PRIMARY KEY,source TEXT NOT NULL,receivedAt TEXT NOT NULL,data TEXT NOT NULL,isRead INTEGER NOT NULL DEFAULT 0,isStarred INTEGER NOT NULL DEFAULT 0,status TEXT NOT NULL DEFAULT 'inbox');
${materialSchema}
${approvalSchema}`;

const parse = (row) => (row ? JSON.parse(row.data) : null);

// `database` injects a ready connection (Cloudflare D1). `skipSchema` leaves table creation to
// `wrangler d1 migrations apply`, so a Worker start costs no setup queries.
export async function createStore(path, { database, skipSchema = false } = {}) {
  const db = database ?? openDatabase(path);
  // Several serverless instances can start at once and set up the same database; a brief lock or
  // a column another instance just added is retried rather than failing the instance.
  for (let attempt = 1; !skipSchema; attempt++) {
    try {
      await db.exec(schema);
      // Databases created before updatedAt existed need the column added once.
      const columns = await db.all("PRAGMA table_info(estimate_requests)");
      if (!columns.some((c) => c.name === "updatedAt")) await db.run("ALTER TABLE estimate_requests ADD COLUMN updatedAt TEXT");
      const approvalColumns = await db.all("PRAGMA table_info(design_approvals)");
      if (!approvalColumns.some((c) => c.name === "feedback")) await db.run("ALTER TABLE design_approvals ADD COLUMN feedback TEXT");
      break;
    } catch (error) {
      if (attempt >= 4) { db.close(); throw error; }
      await new Promise((resolve) => setTimeout(resolve, 150 * attempt));
    }
  }
  const materials = createMaterialStore(db);
  const s = db.statement;

  // One-time business policy upgrade; existing saved quotes retain their own settings.
  await db.batch([
    s("INSERT OR IGNORE INTO config VALUES(1,?)", [JSON.stringify(emptySettings)]),
    s("INSERT OR IGNORE INTO config VALUES(4,?)", ['{"crewPricingVersion":1}']),
    // Pricing v2: lead $75 + helper $31 per hour, $8,000 monthly overhead spread over crew hours, 10% waste and profit.
    s("UPDATE config SET data=json_remove(json_set(data,'$.crewRates',json(?),'$.hourlyRate',53,'$.overheadPerHour',23.08,'$.monthlyOverhead',8000,'$.wastePercent',10,'$.marginPercent',10,'$.weeklyMinimum',5000),'$.overheadPercent') WHERE id=1 AND NOT EXISTS(SELECT 1 FROM config WHERE id=5)", [JSON.stringify({lead:75,helper:31})]),
    s("INSERT OR IGNORE INTO config VALUES(5,?)", ['{"crewPricingVersion":2}']),
    // One-time cleanup: finished job inputs, and price history rows that repeat the previous price.
    s("UPDATE estimate_requests SET data='{}' WHERE state IN ('completed','failed') AND data<>'{}' AND NOT EXISTS(SELECT 1 FROM config WHERE id=7)"),
    s("DELETE FROM material_price_history WHERE NOT EXISTS(SELECT 1 FROM config WHERE id=7) AND rowid IN (SELECT rowid FROM (SELECT rowid, price, LAG(price) OVER (PARTITION BY productId ORDER BY checkedAt) previous FROM material_price_history) WHERE price = previous)"),
    s("INSERT OR IGNORE INTO config VALUES(7,?)", ['{"cleanupVersion":1}']),
  ]);

  // Each reply keeps a light reference to its pages; the full page text is stored once per page version.
  const snapshotKey = (source) => `${source.id}|${source.fetchedAt ?? ""}`;
  const slimSources = (sources = []) => {
    const statements = [];
    const slim = sources.map((source) => {
      if (source.text === undefined && source.content === undefined) return source;
      statements.push(s("INSERT OR IGNORE INTO source_snapshots VALUES(?,?)", [snapshotKey(source), JSON.stringify(source)]));
      const { text, content, productLinks, ...light } = source;
      // A store price list has hundreds of offers: the saved snapshot holds them, each message keeps only a reference.
      if (source.priceList) delete light.offers;
      return { ...light, snapshot: true };
    });
    return { slim, statements };
  };
  const hydrateSources = async (sources = []) =>
    Promise.all(sources.map(async (source) => {
      if (!source?.snapshot) return source;
      return parse(await db.get("SELECT data FROM source_snapshots WHERE key=?", snapshotKey(source))) ?? { ...source, text: "", content: "" };
    }));
  const config = async (id, fallback) => parse(await db.get("SELECT data FROM config WHERE id=?", id)) ?? structuredClone(fallback);
  const saveConfig = (id, value) => db.run("INSERT OR REPLACE INTO config VALUES(?,?)", id, JSON.stringify(value));

  // Builds a message plus the statements that save it, so callers can save it with other changes atomically.
  const messageWrite = (chatId, message) => {
    const { slim, statements } = message.sources ? slimSources(message.sources) : { slim: undefined, statements: [] };
    const m = { ...message, ...(slim ? { sources: slim } : {}), id: randomUUID(), createdAt: new Date().toISOString() };
    // Photo bytes go to their own rows; the message keeps a reference and gets the bytes back when read.
    const stored = { ...m };
    if (m.photos?.some((p) => p.data)) {
      stored.photos = m.photos.map((p) => {
        if (!p.data) return p;
        const blob = randomUUID(), { data, ...rest } = p;
        statements.push(s("INSERT INTO photo_blobs VALUES(?,?)", [blob, data]));
        return { ...rest, blob };
      });
    }
    return { message: m, statements: [...statements, s("INSERT INTO messages VALUES(?,?,?)", [m.id, chatId, JSON.stringify(stored)])] };
  };
  const hydratePhotos = async (message) => {
    if (!message?.photos?.some((p) => p.blob && !p.data)) return message;
    const photos = await Promise.all(message.photos.map(async (p) => {
      if (!p.blob || p.data) return p;
      const row = await db.get("SELECT data FROM photo_blobs WHERE id=?", p.blob);
      const { blob, ...rest } = p;
      return { ...rest, data: row?.data ?? "" };
    }));
    return { ...message, photos };
  };

  return {
    db,
    ...materials,
    saveDesignShare: (token, layout) => db.run("INSERT INTO design_shares VALUES(?,?,?)", token, JSON.stringify(layout), new Date().toISOString()),
    designShare: async (token) => parse(await db.get("SELECT data FROM design_shares WHERE token=?", token)),
    close: () => db.close(),
    chats: () => db.all("SELECT * FROM chats ORDER BY createdAt DESC"),
    chat: async (id) => {
      const c = await db.get("SELECT * FROM chats WHERE id=?", id);
      if (!c) return null;
      const rows = await db.all("SELECT data FROM messages WHERE chatId=? ORDER BY rowid", id);
      return { ...c, messages: await Promise.all(rows.map((row) => hydratePhotos(parse(row)))) };
    },
    createChat: async () => {
      const c = { id: randomUUID(), title: "New estimate", createdAt: new Date().toISOString() };
      await db.run("INSERT INTO chats VALUES(?,?,?)", c.id, c.title, c.createdAt);
      return { ...c, messages: [] };
    },
    titleStatement: (id, title) => s("UPDATE chats SET title=? WHERE id=?", [title.slice(0, 65), id]),
    hydrateSources,
    messageWrite,
    append: async (chatId, message) => {
      const write = messageWrite(chatId, message);
      await db.batch(write.statements);
      return write.message;
    },
    profile: async () => ({ businessName: "", preferredSuppliers: [], setupDismissed: false, ...(await config(2, {})) }),
    saveProfile: (p) => saveConfig(2, p),
    refreshStatus: () => config(3, null),
    saveRefreshStatus: (v) => saveConfig(3, v),
    settings: () => config(1, emptySettings),
    saveSettings: (value) => saveConfig(1, value),
    // Learning from the owner's own changes (see learning.mjs).
    corrections: async () => (await db.all("SELECT data FROM corrections ORDER BY updatedAt DESC LIMIT 500")).map(parse),
    correctionStatements: (list) => list.map((c) => c.remove
      ? s("DELETE FROM corrections WHERE id=?", [c.remove])
      : s("INSERT OR REPLACE INTO corrections VALUES(?,?,?,?,?)", [c.id, c.chatId, c.kind, c.updatedAt, JSON.stringify({ ...c, paused: false })])),
    saveCorrections: (list) => db.batch(list.map((c) => c.remove
      ? s("DELETE FROM corrections WHERE id=?", [c.remove])
      : s("INSERT OR REPLACE INTO corrections VALUES(?,?,?,?,?)", [c.id, c.chatId, c.kind, c.updatedAt, JSON.stringify({ ...c, paused: false })]))),
    quoteConfirmations: async (chatId) => new Map((await db.all("SELECT messageId,data FROM quote_confirmations WHERE chatId=?", chatId)).map(r => [r.messageId, JSON.parse(r.data)])),
    confirmationStatement: (messageId, chatId, value) => s("INSERT OR IGNORE INTO quote_confirmations VALUES(?,?,?)", [messageId, chatId, JSON.stringify(value)]),
    setCorrectionPaused: async (id, paused) => {
      const row = parse(await db.get("SELECT data FROM corrections WHERE id=?", id));
      if (!row) return false;
      await db.run("UPDATE corrections SET data=? WHERE id=?", JSON.stringify({ ...row, paused: Boolean(paused) }), id);
      return true;
    },
    deleteCorrection: async (id) => (await db.run("DELETE FROM corrections WHERE id=?", id)).rowsAffected === 1,
    clearCorrections: () => db.run("DELETE FROM corrections"),
    learningEnabled: async () => (await config(6, { enabled: true })).enabled !== false,
    saveLearningEnabled: (enabled) => saveConfig(6, { enabled: Boolean(enabled) }),
    deleteJob: (jobId) => db.run("DELETE FROM jobs WHERE id=?", jobId),
    jobs: async () => (await db.all("SELECT data FROM jobs ORDER BY createdAt DESC")).map(parse),
    saveJob: async (job) => {
      const existing = await db.get("SELECT id FROM jobs WHERE chatId=? AND messageId=? LIMIT 1", job.chatId, job.messageId);
      const j = { ...job, id: existing?.id ?? job.id ?? randomUUID(), createdAt: job.createdAt ?? new Date().toISOString() };
      await db.run("INSERT OR REPLACE INTO jobs VALUES(?,?,?,?,?)", j.id, j.chatId, j.messageId, j.createdAt, JSON.stringify(j));
      return j;
    },
    fixedPrice: async (messageId) => parse(await db.get("SELECT data FROM fixed_prices WHERE messageId=?", messageId)),
    fixedPriceStatement: (messageId, chatId, value) => s("INSERT OR REPLACE INTO fixed_prices VALUES(?,?,?)", [messageId, chatId, JSON.stringify(value)]),
    estimateContext: (chatId) => db.get("SELECT data FROM estimate_context WHERE chatId=?", chatId).then((row) => (row ? JSON.parse(row.data) : undefined)),
    estimateContextStatement: (chatId, value) => s("INSERT OR REPLACE INTO estimate_context VALUES(?,?)", [chatId, JSON.stringify(value)]),
    fixedPrices: async (chatId) => new Map((await db.all("SELECT messageId,data FROM fixed_prices WHERE chatId=?", chatId)).map((r) => [r.messageId, JSON.parse(r.data)])),
    request: (id) => db.get("SELECT * FROM estimate_requests WHERE id=?", id),
    pendingRequest: (chatId) => db.get("SELECT * FROM estimate_requests WHERE chatId=? AND state IN ('queued','running') ORDER BY rowid LIMIT 1", chatId),
    newRequestStatement: (job) => s("INSERT INTO estimate_requests(id,chatId,state,data,updatedAt) VALUES(?,?,'queued',?,?)", [job.id, job.chatId, job.data, new Date().toISOString()]),
    startRequest: (id) => db.run("UPDATE estimate_requests SET state='running',attempts=attempts+1,updatedAt=? WHERE id=?", new Date().toISOString(), id),
    touchRequest: (id) => db.run("UPDATE estimate_requests SET updatedAt=? WHERE id=? AND state='running'", new Date().toISOString(), id),
    // Only one server instance may take over an interrupted estimate.
    claimStaleRequest: async (id, updatedAt) => (await db.run("UPDATE estimate_requests SET updatedAt=? WHERE id=? AND state IN ('queued','running') AND updatedAt IS ?", new Date().toISOString(), id, updatedAt ?? null)).rowsAffected === 1,
    // A finished job drops its input, which holds the chat and any photos a second time.
    requestStatement: (id, state, { messageId = null, error = null } = {}) => s("UPDATE estimate_requests SET state=?,messageId=?,error=?,updatedAt=?,data='{}' WHERE id=?", [state, messageId, error, new Date().toISOString(), id]),
    sources: async () => (await db.all("SELECT data FROM sources ORDER BY rowid DESC LIMIT 80")).map(parse),
    saveSource: async (source) => {
      const old = await db.get("SELECT id FROM sources WHERE url=?", source.url);
      const r = { ...source, id: old?.id ?? randomUUID() };
      await db.batch([s("INSERT OR REPLACE INTO sources VALUES(?,?,?)", [r.id, r.url, JSON.stringify(r)]), ...materials.indexStatements(r)]);
      return r;
    },
  };
}
