import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';

async function start(path, mode = 'complete') {
  const child = fork(new URL('./fixtures/recovery-server.mjs', import.meta.url), [path, mode], { stdio: ['ignore', 'ignore', 'pipe', 'ipc'] });
  while (true) {
    const [message] = await once(child, 'message');
    if (message.type === 'ready') return { child, base: `http://127.0.0.1:${message.port}` };
  }
}
async function stop(child) {
  const exit = once(child, 'exit');
  child.kill('SIGKILL');
  await exit;
}
const post = (url, body) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
async function status(base, id) { return (await fetch(`${base}/api/estimate-requests/${id}`)).json(); }

test('forced process death resumes saved request once; retries do not duplicate messages', { timeout: 15000 }, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'quote-recovery-'));
  let running;
  try {
    running = await start(join(dir, 'test.sqlite'), 'pause');
    const chat = await (await post(`${running.base}/api/chats`, {})).json();
    const requestId = randomUUID();
    const url = `${running.base}/api/chats/${chat.id}/messages`;
    const response = await post(url, { requestId, text: 'Build staircase' });
    const reader = response.body.getReader();
    assert.match(new TextDecoder().decode((await reader.read()).value), /"type":"request"/);
    assert.equal((await status(running.base, requestId)).state, 'running');
    const duplicate = await (await post(url, { requestId, text: 'Build staircase' })).json();
    assert.equal(duplicate.request.state, 'running');
    await stop(running.child);
    running = null;
    await reader.cancel().catch(() => {});
    running = await start(join(dir, 'test.sqlite'));
    for (let i = 0; i < 100; i++) {
      if ((await status(running.base, requestId)).state === 'completed') break;
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    assert.equal((await status(running.base, requestId)).state, 'completed');
    const recovered = await (await fetch(`${running.base}/api/chats/${chat.id}`)).json();
    assert.deepEqual(recovered.messages.map(m => m.text), ['Build staircase', 'Recovered reply']);
    assert.equal(recovered.pendingRequest, null);
    const duplicateAfterRestart = await post(`${running.base}/api/chats/${chat.id}/messages`, { requestId, text: 'Build staircase' });
    assert.equal((await duplicateAfterRestart.json()).request.state, 'completed');
    const failedId = randomUUID();
    await (await post(`${running.base}/api/chats/${chat.id}/messages`, { requestId: failedId, text: 'fail' })).text();
    assert.equal((await status(running.base, failedId)).state, 'failed');
  } finally {
    if (running) await stop(running.child);
    await rm(dir, { recursive: true, force: true });
  }
});
