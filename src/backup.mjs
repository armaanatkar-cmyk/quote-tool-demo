import { mkdirSync, readdirSync, rmSync, existsSync, renameSync } from "node:fs";
import { join } from "node:path";

// One consistent copy of the local database per day, keeping the newest few.
export async function backupDatabase(db, { dir = ".data/backups", keep = 3, date = new Date() } = {}) {
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `demoshop-${date.toLocaleDateString("en-CA")}.sqlite`);
  if (!existsSync(file)) {
    const partial = `${file}.partial`;
    rmSync(partial, { force: true });
    await db.run("VACUUM INTO ?", partial);
    renameSync(partial, file);
  }
  const saved = readdirSync(dir).filter((name) => /^demoshop-\d{4}-\d{2}-\d{2}\.sqlite$/.test(name)).sort();
  for (const name of saved.slice(0, -keep)) rmSync(join(dir, name), { force: true });
  return file;
}

export function scheduleBackups(store, log = console) {
  const run = () => backupDatabase(store.db).catch((error) => log.error("Database backup failed:", error.message));
  run();
  setInterval(run, 6 * 3600000).unref();
}
