import { createApp } from '../../src/server.mjs';
import { createStore } from '../../src/store.mjs';
const store = await createStore(process.argv[2]);
const server = createApp({ store, agent: async (input) => {
  process.send?.({ type: 'started', text: input.text });
  if (process.argv[3] === 'pause') await new Promise(() => {});
  if (input.text === 'fail') throw Error('Injected failure');
  return { text: 'Recovered reply', stage: 'explanation' };
} });
server.listen(0, '127.0.0.1', () => process.send?.({ type: 'ready', port: server.address().port }));
