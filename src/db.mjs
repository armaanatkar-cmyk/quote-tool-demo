import { createClient } from "@libsql/client";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";

// One SQLite-compatible client for local files, tests (":memory:") and hosted Turso/libSQL in production.
export function databaseUrl(path) {
  if (path) return path === ":memory:" ? ":memory:" : path.includes(":") ? path : `file:${path}`;
  // Hosted Turso over HTTPS, not a WebSocket: serverless instances freeze between requests and a
  // held socket goes dead, so the next query on a warm instance fails. Each HTTP query stands alone.
  if (process.env.TURSO_DATABASE_URL) return process.env.TURSO_DATABASE_URL.trim().replace(/^(libsql|wss):\/\//, "https://").replace(/^ws:\/\//, "http://");
  if (process.env.VERCEL || process.env.RENDER) throw Error("TURSO_DATABASE_URL is not set. Add a Turso database before deploying.");
  return "file:.data/demoshop.db";
}

export function openDatabase(path) {
  const url = databaseUrl(path);
  if (url.startsWith("file:")) mkdirSync(dirname(url.slice(5)), { recursive: true });
  const client = createClient({ url, authToken: url.startsWith("file:") || url === ":memory:" ? undefined : process.env.TURSO_AUTH_TOKEN });
  const plain = (row) => (row ? { ...row } : undefined);
  const statement = (sql, args) => ({ sql, args });
  return {
    client,
    statement,
    get: async (sql, ...args) => plain((await client.execute({ sql, args })).rows[0]),
    all: async (sql, ...args) => (await client.execute({ sql, args })).rows.map(plain),
    run: async (sql, ...args) => client.execute({ sql, args }),
    exec: (sql) => client.executeMultiple(sql),
    // Statements run atomically: all succeed or none are saved.
    batch: (statements) => client.batch(statements.filter(Boolean), "write"),
    close: () => client.close(),
  };
}
