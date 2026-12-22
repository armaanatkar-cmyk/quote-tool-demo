import { test } from "node:test";
import http from "node:http";
import assert from "node:assert/strict";
import { createApp } from "../src/server.mjs";
import { createHandler } from "../src/app.mjs";
import { createStore } from "../src/store.mjs";
import { createAuth } from "../src/auth.mjs";
import { databaseUrl } from "../src/db.mjs";

async function serve(t, options) {
  const store = options.store ?? (await createStore(":memory:"));
  const server = createApp({ agent: async () => ({ text: "ok", stage: "explanation" }), ...options, store });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(async () => { await new Promise((resolve) => server.close(resolve)); store.close(); });
  return { store, base: `http://127.0.0.1:${server.address().port}` };
}

test("a password protects every data route, and a signed session cookie unlocks it", async (t) => {
  const { base } = await serve(t, { auth: createAuth({ password: "correct horse", hosted: false }) });
  assert.equal((await fetch(base + "/api/chats")).status, 401);
  assert.equal((await fetch(base + "/print/a/b")).status, 401);
  assert.equal((await fetch(base + "/")).status, 200, "the page shell is public; it holds no data");
  const login = (password) => fetch(base + "/api/session", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password }) });
  assert.equal((await login("wrong")).status, 401);
  const ok = await login("correct horse");
  assert.equal(ok.status, 200);
  const cookie = ok.headers.get("set-cookie").split(";")[0];
  assert.match(ok.headers.get("set-cookie"), /HttpOnly; SameSite=Lax/);
  assert.equal((await fetch(base + "/api/chats", { headers: { cookie } })).status, 200);
  assert.equal((await fetch(base + "/api/chats", { headers: { cookie: cookie.replace(/.$/, "x") } })).status, 401, "tampered cookie");
  assert.deepEqual(await (await fetch(base + "/api/session", { headers: { cookie } })).json(), { authenticated: true, required: true });
});

test("a hosted copy without APP_PASSWORD refuses to serve data", async (t) => {
  const { base } = await serve(t, { auth: createAuth({ password: "", hosted: true }) });
  const response = await fetch(base + "/api/chats");
  assert.equal(response.status, 503);
  assert.match((await response.json()).error, /APP_PASSWORD/);
});

test("same-origin HTTPS writes are accepted and cross-site writes are rejected", async (t) => {
  const { base } = await serve(t, {});
  const host = new URL(base).host;
  assert.equal((await fetch(base + "/api/chats", { method: "POST", headers: { Origin: `https://${host}` } })).status, 201);
  assert.equal((await fetch(base + "/api/chats", { method: "POST", headers: { Origin: "https://evil.example" } })).status, 403);
});

test("unexpected server errors are logged but not exposed", async (t) => {
  const store = await createStore(":memory:");
  store.chats = async () => { throw Error("SQLITE_BUSY internal detail"); };
  const { base } = await serve(t, { store });
  const original = console.error;
  console.error = () => {};
  try {
    const response = await fetch(base + "/api/chats");
    assert.equal(response.status, 500);
    assert.doesNotMatch((await response.json()).error, /SQLITE/);
  } finally { console.error = original; }
});

test("an estimate whose server stopped sending heartbeats is resumed once when the page checks on it", async (t) => {
  const { store, base } = await serve(t, { agent: async () => ({ text: "Resumed reply", stage: "explanation" }) });
  const chat = await store.createChat();
  const old = new Date(Date.now() - 10 * 60000).toISOString();
  await store.db.run("INSERT INTO estimate_requests(id,chatId,state,attempts,data,updatedAt) VALUES('job-1',?,'running',1,?,?)", chat.id, JSON.stringify({ text: "Build stairs", chat, selected: [] }), old);
  const first = await (await fetch(`${base}/api/estimate-requests/job-1`)).json();
  assert.equal(first.state, "running");
  let state;
  for (let i = 0; i < 50 && state !== "completed"; i++) {
    await new Promise((resolve) => setTimeout(resolve, 10));
    state = (await (await fetch(`${base}/api/estimate-requests/job-1`)).json()).state;
  }
  assert.equal(state, "completed");
  assert.deepEqual((await store.chat(chat.id)).messages.map((m) => m.text), ["Resumed reply"]);
  // A second interruption is reported instead of retried forever.
  await store.db.run("INSERT INTO estimate_requests(id,chatId,state,attempts,data,updatedAt) VALUES('job-2',?,'running',2,'{}',?)", chat.id, old);
  assert.equal((await (await fetch(`${base}/api/estimate-requests/job-2`)).json()).state, "failed");
});

test("the scheduled price refresh requires the cron secret", async (t) => {
  process.env.CRON_SECRET = "cron-test-secret";
  t.after(() => delete process.env.CRON_SECRET);
  const { base } = await serve(t, { collector: async () => ({ pages: [], errors: [] }) });
  assert.equal((await fetch(base + "/api/cron/refresh")).status, 401);
  const response = await fetch(base + "/api/cron/refresh", { headers: { Authorization: "Bearer cron-test-secret" } });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).checked, 0);
});

test("hosted Turso URLs use stateless HTTPS so frozen serverless instances don't reuse a dead socket", (t) => {
  const saved = process.env.TURSO_DATABASE_URL;
  t.after(() => { if (saved === undefined) delete process.env.TURSO_DATABASE_URL; else process.env.TURSO_DATABASE_URL = saved; });
  for (const [given, expected] of [["libsql://db-org.turso.io", "https://db-org.turso.io"], ["wss://db-org.turso.io ", "https://db-org.turso.io"], ["https://db-org.turso.io", "https://db-org.turso.io"], ["ws://127.0.0.1:8080", "http://127.0.0.1:8080"]]) {
    process.env.TURSO_DATABASE_URL = given;
    assert.equal(databaseUrl(), expected);
  }
});

test("a failed database open is retried on the next request instead of failing the instance for good", async (t) => {
  const real = await createStore(":memory:");
  t.after(() => real.close());
  let opens = 0;
  const handler = createHandler({ store: async () => { opens++; if (opens === 1) throw Error("database is locked"); return real; }, auth: createAuth({ password: "" , hosted: false }) });
  const call = () => new Promise((resolve) => { let status; handler({ method: "GET", url: "/api/chats", headers: { host: "x" } }, { writeHead(s) { status = s; }, setHeader() {}, end() { resolve(status); } }); });
  const errors = console.error; console.error = () => {};
  try { assert.equal(await call(), 500); } finally { console.error = errors; }
  assert.equal(await call(), 200);
  assert.equal(await call(), 200);
  assert.equal(opens, 2);
});


test("opaque and malformed origins cannot write data", async (t) => {
  const { base } = await serve(t, {});
  for (const origin of ["null", "invalid-origin"]) {
    const response = await fetch(base + "/api/chats", { method: "POST", headers: { Origin: origin } });
    assert.equal(response.status, 403);
  }
  assert.deepEqual(await (await fetch(base + "/api/chats")).json(), []);
});

test("malformed request URLs return 400 and the server keeps serving", async (t) => {
  const { base } = await serve(t, {});
  const response = await new Promise((resolve, reject) => {
    const req = http.get(base, { path: "http://[invalid" }, (res) => {
      res.resume();
      res.on("end", () => resolve(res.statusCode));
    });
    req.on("error", reject);
  });
  assert.equal(response, 400);
  assert.equal((await fetch(base + "/api/health")).status, 200);
});

test('Render requires the editor password and a durable hosted database', t => {
 const saved={RENDER:process.env.RENDER,APP_PASSWORD:process.env.APP_PASSWORD,TURSO_DATABASE_URL:process.env.TURSO_DATABASE_URL};
 t.after(()=>{for(const [key,value] of Object.entries(saved)){if(value===undefined)delete process.env[key];else process.env[key]=value;}});
 process.env.RENDER='true';delete process.env.APP_PASSWORD;delete process.env.TURSO_DATABASE_URL;
 assert.equal(createAuth().configured,false);
 assert.throws(()=>databaseUrl(),/TURSO_DATABASE_URL/);
});
