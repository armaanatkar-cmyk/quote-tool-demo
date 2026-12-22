import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createStore } from "../src/store.mjs";
import { createApp } from "../src/server.mjs";
import { backupDatabase } from "../src/backup.mjs";

async function start(options) {
  const server = createApp(options);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  return { server, port: server.address().port, base: `http://127.0.0.1:${server.address().port}` };
}

test("two messages arriving together start only one estimate, and the finished job drops its input", async () => {
  const store = await createStore(":memory:");
  let runs = 0;
  const { server, base } = await start({ store, agent: async () => { runs++; await new Promise((r) => setTimeout(r, 100)); return { text: "ok", stage: "clarify" }; } });
  const chat = await store.createChat();
  const send = () => fetch(`${base}/api/chats/${chat.id}/messages`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: "Build a shelf" }) });
  const responses = await Promise.all([send(), send()]);
  await Promise.all(responses.map((r) => r.text()));
  assert.deepEqual(responses.map((r) => r.status).sort(), [200, 409]);
  assert.equal(runs, 1);
  assert.deepEqual((await store.db.all("SELECT state,data FROM estimate_requests")), [{ state: "completed", data: "{}" }]);
  // The claim is released, so the next message goes through.
  const next = await send();
  await next.text();
  assert.equal(next.status, 200);
  server.close();
});

test("a local-only server refuses other host names but still takes the signed webhook", async () => {
  const store = await createStore(":memory:");
  const { server, port } = await start({ store, localOnly: true });
  const status = (path, host, method = "GET") => new Promise((resolve, reject) => {
    http.request({ port, path, method, headers: { host } }, (res) => { res.resume(); resolve(res.statusCode); }).on("error", reject).end();
  });
  assert.equal(await status("/api/health", "attacker.example"), 403);
  assert.equal(await status("/api/health", `localhost:${port}`), 200);
  assert.notEqual(await status("/api/webhooks/kapso", "tunnel.example", "POST"), 403);
  server.close();
});

test("price history records changes, not every check", async () => {
  const store = await createStore(":memory:");
  const page = (price, fetchedAt) => ({ url: "https://shop.example/products/board", title: "Oak board", text: "Oak board", fetchedAt, catalogVersion: 2, offers: [{ id: "o1", name: "Oak board", price, currency: "CAD", url: "https://shop.example/products/board" }] });
  await store.saveSource(page(10, "2026-01-01T00:00:00Z"));
  await store.saveSource(page(10, "2026-01-02T00:00:00Z"));
  await store.saveSource(page(12, "2026-01-03T00:00:00Z"));
  await store.saveSource(page(10, "2026-01-04T00:00:00Z"));
  assert.equal((await store.materialStats()).priceHistory, 3);
});

test("one-time cleanup removes repeated history and finished job inputs from an existing database", async () => {
  const dir = mkdtempSync(join(tmpdir(), "nm-clean-"));
  const file = join(dir, "db.sqlite");
  let store = await createStore(file);
  for (const day of [1, 2, 3]) await store.db.run("INSERT INTO material_price_history VALUES('p',?,10,'CAD','{}')", `2026-01-0${day}`);
  await store.db.run("INSERT INTO estimate_requests(id,chatId,state,data) VALUES('a','c','completed','big'),('b','c','queued','keep')");
  await store.db.run("DELETE FROM config WHERE id=7");
  store.close();
  store = await createStore(file);
  assert.equal((await store.materialStats()).priceHistory, 1);
  assert.deepEqual((await store.db.all("SELECT data FROM estimate_requests ORDER BY id")).map((r) => r.data), ["{}", "keep"]);
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

test("daily backups keep the newest three readable copies", async () => {
  const dir = mkdtempSync(join(tmpdir(), "nm-backup-"));
  const store = await createStore(join(dir, "db.sqlite"));
  await store.createChat();
  const backups = join(dir, "backups");
  let newest;
  for (const day of [1, 2, 3, 4]) newest = await backupDatabase(store.db, { dir: backups, date: new Date(2026, 0, day, 12) });
  assert.deepEqual(readdirSync(backups).sort(), [2, 3, 4].map((d) => `demoshop-2026-01-0${d}.sqlite`));
  const copy = await createStore(newest);
  assert.equal((await copy.chats()).length, 1);
  copy.close();
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

test("page text sent to the model is capped, and every page keeps at least an excerpt", async () => {
  const { promptSources } = await import("../src/agent.mjs");
  const sized = promptSources(Array.from({ length: 36 }, (_, i) => ({ id: `s${i}`, text: "x".repeat(20000) })));
  assert.equal(sized.length, 36);
  assert.ok(sized.every((s) => s.text.length >= 600 && s.text.length <= 8000));
  assert.ok(sized.reduce((n, s) => n + s.text.length, 0) <= 120000 + 36 * 600);
});

test("an unconfirmed web price stays linked and labelled, also after a recalculation", async () => {
  const { calculateQuote, rawDraft } = await import("../src/quote.mjs");
  const { listingReply } = await import("../src/quote-chat.mjs");
  const source = { id: "s1", url: "https://shop.example/oak-board", fetchedAt: new Date().toISOString(), text: "Red oak board CAD $72.00 each" };
  const settings = { hourlyRate: 80, overheadPerHour: 10, wastePercent: 10, marginPercent: 20 };
  const first = calculateQuote({ title: "Shelf", location: "Burnaby", assumptions: [], labor: [], materials: [{ item: "Oak board", quantity: 2, unit: "board", unitPrice: 72, currency: "CAD", sourceId: "s1", excerpt: source.text }] }, [source], settings);
  const again = calculateQuote(rawDraft(first), [source], settings);
  for (const q of [first, again]) {
    const item = listingReply("sources", q).listing.groups[0].items[0];
    assert.equal(item.href, source.url);
    assert.match(item.text, /Seen on shop\.example, not confirmed/);
    assert.equal(q.materials[0].unitPrice, null);
  }
});

test("the hosted database migrations create every table the app uses", async () => {
  const { readFile } = await import("node:fs/promises");
  const { schema } = await import("../src/store.mjs");
  const dir = new URL("../migrations/", import.meta.url);
  const migrated = (await Promise.all(readdirSync(dir).map((f) => readFile(new URL(f, dir), "utf8")))).join("\n");
  const tables = (sql) => [...sql.matchAll(/CREATE TABLE IF NOT EXISTS (\w+)/g)].map((m) => m[1]).sort();
  assert.deepEqual(tables(migrated), tables(schema));
});
