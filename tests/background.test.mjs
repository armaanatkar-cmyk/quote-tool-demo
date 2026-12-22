import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { servicePlan } from '../scripts/background-service.mjs';

const options = { root: '/tmp/quote tool & test', home: '/tmp/home', node: '/opt/node path/node', uid: 501 };
test('login services preserve paths with spaces and escape service configuration syntax', () => {
  const mac = servicePlan({ ...options, platform: 'darwin' });
  assert.match(mac.content, /quote tool &amp; test/);
  assert.deepEqual(mac.start, ['launchctl', ['bootstrap', 'gui/501', mac.path]]);
  assert.equal(mac.id, servicePlan({ ...options, platform: 'linux' }).id);
  assert.notEqual(mac.id, servicePlan({ ...options, platform: 'darwin', root: '/different' }).id);
  const linux = servicePlan({ ...options, platform: 'linux', root: '/tmp/100% quote' });
  assert.match(linux.content, /WorkingDirectory="\/tmp\/100%% quote"/);
  assert.match(linux.content, /Restart=always/);
  const windows = servicePlan({ ...options, platform: 'win32' });
  assert.match(windows.path, /Startup/);
  assert.match(windows.content, /, 0, False/);
  assert.equal(servicePlan({ ...options, platform: 'unsupported' }), null);
});

const waitFor = async (fn) => {
  for (let i = 0; i < 200; i++) { if (await fn()) return; await new Promise(r => setTimeout(r, 100)); }
  assert.fail('Background process did not reach expected state');
};
test('background supervisor reloads configuration, rejects duplicates, and stops its child', { skip: process.platform === 'win32', timeout: 30000 }, async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'demo-background-'));
  await mkdir(join(root, 'scripts')); await mkdir(join(root, 'src'));
  await writeFile(join(root, 'scripts/background-runner.mjs'), await readFile(new URL('../scripts/background-runner.mjs', import.meta.url)));
  const result = join(root, 'result.json');
  await writeFile(join(root, 'src/server.mjs'), `import {writeFileSync} from 'node:fs'; writeFileSync(${JSON.stringify(result)},JSON.stringify({pid:process.pid,value:process.env.TEST_VALUE,port:process.env.PORT})); setInterval(()=>{},1000);`);
  await writeFile(join(root, '.env.local'), 'TEST_VALUE=first\nPORT=32123\n');
  const runner = join(root, 'scripts/background-runner.mjs');
  const child = spawn(process.execPath, [runner], { stdio: 'ignore', env: { ...process.env, PORT: '9999' } });
  const exited = once(child, 'exit');
  let pid;
  t.after(async () => { child.kill(); await exited; if (pid) { try { process.kill(pid, 'SIGKILL'); } catch {} } await rm(root, { recursive: true, force: true }); });
  const state = async () => { try { return JSON.parse(await readFile(result, 'utf8')); } catch { return {}; } };
  await waitFor(async () => (await state()).value === 'first');
  pid = (await state()).pid;
  assert.equal((await state()).port, '32123', 'terminal PORT must not override .env.local');
  const duplicate = spawn(process.execPath, [runner], { stdio: 'ignore' });
  assert.equal((await once(duplicate, 'exit'))[0], 1);
  await writeFile(join(root, '.env.local'), 'TEST_VALUE=second\n');
  await waitFor(async () => (await state()).value === 'second');
  assert.notEqual((await state()).pid, pid);
  pid = (await state()).pid;
  process.kill(pid, 'SIGKILL');
  await waitFor(async () => { const current = await state(); return current.pid && current.pid !== pid; });
  pid = (await state()).pid;
  child.kill(); await exited;
  assert.throws(() => process.kill(pid, 0), /ESRCH/);
});
