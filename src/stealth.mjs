// Local installs: the agent reads searches and web pages in Scrapling's disguised browser
// (StealthySession via scripts/stealth_fetch.py). Off on Vercel, off when Python or Scrapling is not
// installed, and off with STEALTH_FETCH=0. See README "Stealth search".
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// import.meta.url does not exist on Workers (there is no Python there either), so the path stays empty.
const root = import.meta.url ? join(dirname(fileURLToPath(import.meta.url)), "..") : "";
const python = process.env.STEALTH_PYTHON || (process.platform === "win32" ? join(root, ".venv", "Scripts", "python.exe") : join(root, ".venv", "bin", "python"));
const worker = join(root, "scripts", "stealth_fetch.py");

export function stealthEnabled(env = process.env) {
  return Boolean(root) && !env.VERCEL && !env.CLOUDFLARE && env.STEALTH_FETCH !== "0" && existsSync(python) && existsSync(worker);
}

export function createStealthFetcher({ startTimeoutMs = 90000 } = {}) {
  let child = null, ready = null, nextId = 1, broken = false;
  const waiting = new Map();

  const fail = (message) => {
    for (const { reject } of waiting.values()) reject(Error(message));
    waiting.clear();
    child = null; ready = null;
  };

  function start() {
    if (ready) return ready;
    child = spawn(python, ["-I", worker], { stdio: ["pipe", "pipe", "ignore"] });
    let buffer = "";
    ready = new Promise((resolve, reject) => {
      const timer = setTimeout(() => { broken = true; reject(Error("Stealth browser did not start")); child?.kill(); }, startTimeoutMs);
      child.stdout.on("data", (chunk) => {
        buffer += chunk;
        let newline;
        while ((newline = buffer.indexOf("\n")) >= 0) {
          const line = buffer.slice(0, newline); buffer = buffer.slice(newline + 1);
          let message; try { message = JSON.parse(line); } catch { continue; }
          if (message.ready) { clearTimeout(timer); resolve(); continue; }
          const pending = waiting.get(message.id);
          if (!pending) continue;
          waiting.delete(message.id);
          if (message.error) pending.reject(Error(message.error)); else pending.resolve(message);
        }
      });
      child.on("error", (error) => { clearTimeout(timer); broken = true; reject(error); fail("Stealth browser unavailable"); });
      child.on("exit", () => { clearTimeout(timer); reject(Error("Stealth browser stopped")); fail("Stealth browser stopped"); });
    });
    ready.catch(() => {});
    return ready;
  }

  // The worker reads up to 3 pages at once and queues the rest; each request's time limit counts
  // from when it was asked, so queued pages still respect the research deadline.
  async function fetch(url, timeoutMs = 60000) {
    const deadline = Date.now() + timeoutMs;
    if (broken) throw Error("Stealth browser unavailable");
    await start();
    const remaining = deadline - Date.now();
    if (remaining < 1000) throw Error("Research time budget reached; some prices remain unconfirmed");
    const id = nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { waiting.delete(id); reject(Error("Stealth fetch timed out")); }, remaining);
      waiting.set(id, { resolve: (m) => { clearTimeout(timer); resolve(m); }, reject: (e) => { clearTimeout(timer); reject(e); } });
      child.stdin.write(JSON.stringify({ id, url }) + "\n");
    });
  }

  const close = () => { child?.stdin.end(); child?.kill(); child = null; ready = null; };
  return { fetch, close };
}
