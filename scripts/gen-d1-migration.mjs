// Writes migrations/0001_init.sql from the app's own schema so D1 and the local database never drift.
// Run after changing a CREATE TABLE in src/: node scripts/gen-d1-migration.mjs
import { mkdirSync, writeFileSync } from "node:fs";
import { schema } from "../src/store.mjs";
import { splitStatements } from "../src/db-d1.mjs";

mkdirSync("migrations", { recursive: true });
const sql = splitStatements(schema).map((statement) => statement + ";").join("\n") + "\n";
writeFileSync("migrations/0001_init.sql", sql);
console.log(`migrations/0001_init.sql: ${splitStatements(schema).length} statements`);
