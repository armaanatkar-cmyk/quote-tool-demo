import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { createApp } from '../src/server.mjs';
import { createStore } from '../src/store.mjs';

const post = (url, body) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

test('Stop ends a running estimate: stream says Stopped, no error reply is saved, the chat is free again', { timeout: 15000 }, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'quote-stop-'));
  const store = await createStore(join(dir, 'test.sqlite'));
  let calls = 0;
  const server = createApp({ store, agent: async () => { calls++; if (calls === 1) await new Promise(() => {}); return { text: 'Second reply', stage: 'explanation' }; } });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const chat = await (await post(`${base}/api/chats`, {})).json();
    const requestId = randomUUID();
    const response = await post(`${base}/api/chats/${chat.id}/messages`, { requestId, text: 'Build a staircase with 15 steps' });
    const reader = response.body.getReader();
    await reader.read(); // the "request" event: the estimate is running
    const stopped = await (await post(`${base}/api/estimate-requests/${requestId}/stop`, {})).json();
    assert.equal(stopped.stopped, true);
    let rest = '';
    for (let part = await reader.read(); !part.done; part = await reader.read()) rest += new TextDecoder().decode(part.value);
    assert.match(rest, /"error":"Stopped\."/);
    const job = await (await fetch(`${base}/api/estimate-requests/${requestId}`)).json();
    assert.equal(job.state, 'failed');
    const saved = await (await fetch(`${base}/api/chats/${chat.id}`)).json();
    assert.deepEqual(saved.messages.map((m) => m.role), ['user']);
    // The chat accepts a new message straight away.
    const next = await post(`${base}/api/chats/${chat.id}/messages`, { requestId: randomUUID(), text: 'Never mind, a bookshelf' });
    assert.equal(next.status, 200);
    assert.match(await next.text(), /"type":"message"/);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await store.close?.();
    await rm(dir, { recursive: true, force: true });
  }
});
