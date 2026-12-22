// Auto-update for client installs. Run by the Mac app on every launch (and by `pnpm app:update`).
//
//   fetch -> fast-forward to origin/<branch> -> install if dependencies changed -> rebuild + restart
//   -> wait for the server to answer -> if it does not, go back to the version that worked.
//
// It only ever updates a clone that is checked out on the update branch (default "stable", override with
// UPDATE_BRANCH in .env.local), so a development clone on main is never touched. It never throws: a
// failed or offline update must not stop the app from opening the version already installed.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const sh = (cmd, args, { cwd, timeout = 60000 } = {}) => {
  const r = spawnSync(cmd, args, { cwd, encoding: "utf8", timeout, env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } });
  return { ok: r.status === 0, out: (r.stdout ?? "").trim(), err: (r.stderr ?? "").trim() || r.error?.message || "" };
};

export function readEnvFile(root) {
  try {
    return Object.fromEntries(readFileSync(join(root, ".env.local"), "utf8").split("\n")
      .map((line) => line.match(/^([A-Z_][A-Z0-9_]*)=(.*)$/)).filter(Boolean).map(([, k, v]) => [k, v.trim().replace(/^["']|["']$/g, "")]));
  } catch { return {}; }
}

/**
 * Returns { status, from, to } where status is one of:
 * skipped (not an update install / offline / local edits), current, updated, rolled-back, failed.
 */
export async function updateApp({
  root, branch = "stable", log = () => {},
  git = (args, o) => sh("git", args, { cwd: root, ...o }),
  install = () => sh("pnpm", ["install", "--frozen-lockfile"], { cwd: root, timeout: 600000 }),
  restart = () => sh(process.execPath, [join(root, "scripts", "setup-background.mjs"), "--strict"], { cwd: root, timeout: 600000 }),
  healthy = async () => false,
} = {}) {
  const data = join(root, ".data");
  mkdirSync(data, { recursive: true });
  const badFile = join(data, "update-bad-commits.txt");
  const knownBad = () => (existsSync(badFile) ? readFileSync(badFile, "utf8").split("\n") : []);

  if (!git(["rev-parse", "--git-dir"]).ok) return { status: "skipped", reason: "not a git clone" };
  const current = git(["rev-parse", "--abbrev-ref", "HEAD"]).out;
  if (current !== branch) return { status: "skipped", reason: `on ${current}, not ${branch} (development clone)` };
  if (git(["status", "--porcelain", "--untracked-files=no"]).out) return { status: "skipped", reason: "local changes in tracked files" };

  const fetched = git(["fetch", "--quiet", "origin", branch], { timeout: 30000 });
  if (!fetched.ok) return { status: "skipped", reason: `could not reach the repository (${fetched.err.slice(0, 120)})` };

  const from = git(["rev-parse", "HEAD"]).out, to = git(["rev-parse", `origin/${branch}`]).out;
  if (!to || from === to) return { status: "current", from, to: from };
  if (knownBad().includes(to)) return { status: "skipped", reason: "that version failed to start before; waiting for a newer one", from, to };
  if (!git(["merge-base", "--is-ancestor", from, to]).ok) return { status: "skipped", reason: "local history differs from the update branch", from, to };

  const changed = git(["diff", "--name-only", from, to]).out.split("\n");
  const needsInstall = changed.some((file) => file === "package.json" || file === "pnpm-lock.yaml");
  const apply = (target) => {
    const reset = git(["reset", "--hard", target]);
    if (!reset.ok) return reset;
    if (needsInstall) { const done = install(); if (!done.ok) return done; }
    return restart();
  };

  log(`Updating ${from.slice(0, 7)} -> ${to.slice(0, 7)}${needsInstall ? " (dependencies changed)" : ""}`);
  const applied = apply(to);
  if (applied.ok && (await healthy())) {
    writeFileSync(join(data, "update-last-good.txt"), to + "\n");
    return { status: "updated", from, to };
  }
  log(`The new version did not start (${(applied.err || "no response").slice(0, 160)}). Going back to ${from.slice(0, 7)}.`);
  writeFileSync(badFile, [...knownBad(), to].join("\n"));
  const back = apply(from);
  const ok = back.ok && (await healthy());
  return { status: ok ? "rolled-back" : "failed", from, to, error: back.err?.slice(0, 200) };
}

// Command line: used by the launcher.
if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  const root = join(import.meta.dirname, "..");
  const env = readEnvFile(root);
  const branch = env.UPDATE_BRANCH || "stable";
  const port = env.PORT || process.env.PORT || "3000";
  const healthy = async () => {
    for (let i = 0; i < 60; i++) {
      try { if ((await fetch(`http://localhost:${port}/api/health`, { signal: AbortSignal.timeout(2000) })).ok) return true; } catch {}
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
    return false;
  };
  const stamp = () => new Date().toISOString();
  try {
    const result = await updateApp({ root, branch, healthy, log: (m) => console.log(`[update ${stamp()}] ${m}`) });
    console.log(`[update ${stamp()}] ${result.status}${result.reason ? `: ${result.reason}` : ""}`);
    process.exitCode = result.status === "failed" ? 1 : 0;
  } catch (error) {
    console.log(`[update ${stamp()}] skipped: ${error.message}`);
  }
}
