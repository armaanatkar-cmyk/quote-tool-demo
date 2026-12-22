// Copy saved conversations, settings, jobs and the price catalog from a local database into the
// configured database (TURSO_DATABASE_URL). Safe to re-run: existing rows are kept, never overwritten.
//   node --env-file=.env.local scripts/import-data.mjs path/to/demoshop.sqlite [--catalog]
// --catalog copies only the material price catalog (products, price history, supplier pages) and settings/profile.
import { openDatabase } from "../src/db.mjs";
import { createStore } from "../src/store.mjs";

const from = process.argv.slice(2).find((a) => !a.startsWith("--"));
if (!from) { console.error("Usage: pnpm db:import path/to/demoshop.sqlite"); process.exit(1); }
const source = openDatabase(from);
const target = await createStore();
const catalogOnly = process.argv.includes("--catalog");
const allTables = ["chats", "messages", "sources", "config", "source_snapshots", "jobs", "fixed_prices", "estimate_context", "estimate_requests", "material_products", "material_price_history", "material_lookups"];
const tables = catalogOnly ? ["config", "sources", "material_products", "material_price_history", "material_lookups"] : allTables;
try {
  for (const table of tables) {
    const exists = await source.get("SELECT name FROM sqlite_master WHERE type='table' AND name=?", table);
    if (!exists) continue;
    // Keep rowid order so conversation messages stay in sequence.
    const rows = await source.all(`SELECT * FROM ${table} ORDER BY rowid`);
    // Unfinished local work cannot resume elsewhere; import it as failed so it does not block its conversation.
    if (table === "estimate_requests") for (const row of rows) if (["queued", "running"].includes(row.state)) Object.assign(row, { state: "failed", error: "Interrupted during move" });
    for (let i = 0; i < rows.length; i += 200) {
      await target.db.batch(rows.slice(i, i + 200).map((row) => {
        const columns = Object.keys(row);
        return target.db.statement(`INSERT OR IGNORE INTO ${table}(${columns.join(",")}) VALUES(${columns.map(() => "?").join(",")})`, columns.map((c) => row[c]));
      }));
    }
    console.log(`${table}: ${rows.length} rows`);
  }
} finally { source.close(); target.close(); }
