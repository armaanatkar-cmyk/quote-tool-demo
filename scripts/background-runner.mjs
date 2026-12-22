// A small supervisor: reload .env.local when it changes and restart after crashes.
import { spawn } from 'node:child_process';
import { statSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { createHash } from 'node:crypto';

const root = join(import.meta.dirname, '..');
// An OS-held lock prevents duplicate supervisors, including repeated installs on Windows.
const name = createHash('sha256').update(root).digest('hex').slice(0, 20);
const lock = createServer();
const address = process.platform === 'win32' ? `\\\\.\\pipe\\demoshop-${name}` : '\0demoshop-' + name;
// macOS has no abstract sockets; use a deterministic localhost port there.
const endpoint = process.platform === 'darwin' ? { host: '127.0.0.1', port: 40000 + parseInt(name.slice(0, 6), 16) % 20000 } : address;
let child, timer, restarting = false, stopping = false;
const envStamp = () => { try { return statSync(join(root, '.env.local')).mtimeMs; } catch { return 0; } };
let stamp = envStamp();
const start = () => {
  if (stopping) return;
  restarting = false;
  // Keep launch environments independent of whichever terminal ran pnpm install.
  const env = { ...process.env };
  for (const key of ['PORT', 'CONDUCTOR_PORT', 'HOST', 'VERCEL', 'CI', 'NODE_OPTIONS', 'TURSO_DATABASE_URL', 'TURSO_AUTH_TOKEN', 'AI_GATEWAY_API_KEY', 'APP_PASSWORD']) delete env[key];
  child = spawn(process.execPath, ['--env-file-if-exists=.env.local', 'src/server.mjs'], { cwd: root, env, stdio: 'inherit' });
  child.on('error', error => console.error('[background]', error.message));
  child.on('exit', () => { child = null; if (!stopping) timer = setTimeout(start, restarting ? 100 : 15000); });
};
const stop = () => {
  stopping = true;
  clearTimeout(timer);
  clearInterval(watch);
  if (child) { child.kill(); setTimeout(() => { child?.kill('SIGKILL'); process.exit(0); }, 5000).unref(); }
  else process.exit(0);
  lock.close();
};
const watch = setInterval(() => {
  const next = envStamp();
  if (next !== stamp) { stamp = next; if (child) { restarting = true; child.kill(); } }
}, 2000);
lock.on('error', (error) => { console.error('[background] Another runner is active or the lock is unavailable:', error.message); clearInterval(watch); process.exit(1); });
lock.listen(endpoint, start);
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
