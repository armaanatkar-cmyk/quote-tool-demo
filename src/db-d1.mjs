// Cloudflare D1 behind the same small interface as db.mjs (get / all / run / exec / batch / statement),
// so store.mjs and material-store.mjs run unchanged on Workers.
const clean = (args) => args.map((value) => (value === undefined ? null : typeof value === "boolean" ? Number(value) : value));

// Schema text -> individual statements (drops "--" comment lines; every statement ends with ";").
export function splitStatements(sql) {
  return sql
    .split("\n")
    .filter((line) => !line.trim().startsWith("--"))
    .join("\n")
    .split(/;\s*(?:\n|$)/)
    .map((statement) => statement.trim())
    .filter(Boolean);
}

export function openD1(binding) {
  const prepare = (sql, args = []) => binding.prepare(sql).bind(...clean(args));
  return {
    client: binding,
    statement: (sql, args) => ({ sql, args }),
    get: async (sql, ...args) => {
      const row = await prepare(sql, args).first();
      return row ? { ...row } : undefined;
    },
    all: async (sql, ...args) => (await prepare(sql, args).all()).results.map((row) => ({ ...row })),
    run: async (sql, ...args) => {
      const result = await prepare(sql, args).run();
      return { rowsAffected: result.meta?.changes ?? 0 };
    },
    exec: async (sql) => {
      const statements = splitStatements(sql);
      if (statements.length) await binding.batch(statements.map((statement) => binding.prepare(statement)));
    },
    // D1 batches are transactional: all statements succeed or none are saved.
    batch: async (statements) => {
      const list = statements.filter(Boolean);
      if (list.length) await binding.batch(list.map(({ sql, args }) => prepare(sql, args)));
    },
    close: () => {},
  };
}
