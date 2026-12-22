// Runs after `pnpm install` (postinstall): sets up the local stealth search (Python venv, Scrapling,
// its browser) so a fresh clone gets it with no extra step. Skipped on Vercel/CI and with
// STEALTH_FETCH=0. Never fails the install: if something is missing it explains and the app falls
// back to plain requests. Re-run any time with `pnpm setup:stealth`.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const venv = join(root, ".venv");
const windows = process.platform === "win32";
const python = join(venv, windows ? "Scripts" : "bin", windows ? "python.exe" : "python");
const scrapling = join(venv, windows ? "Scripts" : "bin", windows ? "scrapling.exe" : "scrapling");
const requirements = join(root, "requirements-stealth.txt");
const marker = join(venv, ".stealth-ready");
const force = process.argv.includes("--force");
const say = (message) => console.log(`[stealth search] ${message}`);

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { cwd: root, stdio: options.quiet ? "pipe" : "inherit", encoding: "utf8", env: { ...process.env, ...options.env } });
  return { ok: result.status === 0, out: `${result.stdout ?? ""}${result.stderr ?? ""}`.trim() };
}

function findPython() {
  for (const candidate of windows ? ["py", "python"] : ["python3", "python"]) {
    const args = candidate === "py" ? ["-3", "-c"] : ["-c"];
    const r = run(candidate, [...args, "import sys; print('%d.%d' % sys.version_info[:2])"], { quiet: true });
    if (!r.ok) continue;
    const [major, minor] = r.out.split(".").map(Number);
    if (major === 3 && minor >= 10) return candidate === "py" ? ["py", "-3"] : [candidate];
  }
  return null;
}

function main() {
  if (process.env.VERCEL || process.env.CI || process.env.STEALTH_FETCH === "0") return say("skipped (hosted/CI build or STEALTH_FETCH=0).");
  const wanted = readFileSync(requirements, "utf8").trim();
  if (!force && existsSync(marker) && readFileSync(marker, "utf8").trim() === wanted) return say("ready.");

  const system = findPython();
  if (!system) return say("needs Python 3.10+ (python.org). Install it, then run `pnpm setup:stealth`. The app works without it, using plain requests.");

  say("setting up Scrapling and its browser (first time only; a few hundred MB)…");
  if (!existsSync(python) && !run(system[0], [...system.slice(1), "-m", "venv", venv]).ok) return say("could not create .venv. Run `pnpm setup:stealth` to retry.");
  if (!run(python, ["-m", "pip", "install", "--quiet", "--disable-pip-version-check", "-r", requirements]).ok) return say("could not install Scrapling (network?). Run `pnpm setup:stealth` to retry.");
  // Python from python.org on macOS lacks system certificates; point downloads at certifi's bundle.
  const certifi = run(python, ["-c", "import certifi; print(certifi.where())"], { quiet: true });
  const env = certifi.ok && certifi.out ? { SSL_CERT_FILE: certifi.out, REQUESTS_CA_BUNDLE: certifi.out } : {};
  if (!run(scrapling, ["install"], { env }).ok) return say("could not download the browser. Run `pnpm setup:stealth` to retry.");
  writeFileSync(marker, wanted + "\n");
  say("ready. Quotes will search with the Scrapling stealth browser.");
}

try { main(); } catch (error) { say(`setup skipped: ${error.message}. Run \`pnpm setup:stealth\` to retry.`); }
process.exit(0);
