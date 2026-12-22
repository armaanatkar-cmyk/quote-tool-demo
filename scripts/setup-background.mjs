import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { homedir } from 'node:os';
import { servicePlan } from './background-service.mjs';

const root = join(import.meta.dirname, '..');
const remove = process.argv.includes('--remove');
const say = message => console.log(`[background] ${message}`);
const run = ([cmd, args]) => {
  const r = spawnSync(cmd, args, { cwd: root, encoding: 'utf8' });
  if (r.error || r.status !== 0) throw Error(r.error?.message || r.stderr?.trim() || `${cmd} failed`);
};
try {
  if (!remove && (process.env.CI || process.env.VERCEL || process.env.DEMOSHOP_BACKGROUND === '0')) {
    say('Skipped (CI, hosted build, or DEMOSHOP_BACKGROUND=0).');
  } else {
    const plan = servicePlan({ platform: process.platform, root, home: homedir(), node: process.execPath, uid: process.getuid?.() });
    if (!plan) throw Error('This operating system is not supported. Use pnpm start.');
    if (remove) {
      if (plan.stop) { try { run(plan.stop); } catch {} }
      rmSync(plan.path, { force: true });
      if (plan.reload) run(plan.reload);
      say('Automatic login startup removed. On Windows, sign out to stop an already running copy.');
    } else {
      // Build once at install time, rather than on every login/restart.
      run([process.execPath, ['scripts/build-ui.mjs']]);
      mkdirSync(join(root, '.data'), { recursive: true });
      mkdirSync(dirname(plan.path), { recursive: true });
      if (plan.stop) { try { run(plan.stop); } catch {} }
      writeFileSync(plan.path, process.platform === "win32" ? "\ufeff" + plan.content : plan.content, process.platform === "win32" ? "utf16le" : "utf8");
      if (plan.reload) run(plan.reload);
      run(process.platform === 'win32' ? ['wscript.exe', [plan.path]] : plan.start);
      say('Enabled now and at login. Open http://localhost:3000 (or the PORT in .env.local).');
      say('Add your API key to .env.local; changes reload automatically. Disable: pnpm background:remove');
    }
  }
} catch (error) {
  say(`Could not configure automatic startup: ${error.message}. Retry with pnpm background:install, or run pnpm start.`);
  // Optional login integration must never break dependency installation.
  if (process.argv.includes('--strict')) process.exitCode = 1;
}
