// Opt-in deployment check: no model calls, project data or arbitrary caller-supplied URLs.
import { readFile } from 'node:fs/promises';
import { createStealthFetcher } from './stealth.mjs';

export async function checkScraperMemory() {
  const mib = n => Math.round(Number(n) / 1024 / 1024);
  const read = async paths => {
    for (const path of paths) {
      try { return (await readFile(path, 'utf8')).trim(); } catch {}
    }
    return null;
  };
  const memory = () => read(['/sys/fs/cgroup/memory.current', '/sys/fs/cgroup/memory/memory.usage_in_bytes']);
  const limit = await read(['/sys/fs/cgroup/memory.max', '/sys/fs/cgroup/memory/memory.limit_in_bytes']);
  let peak = 0;
  const sample = async () => { const value = Number(await memory()); if (Number.isFinite(value)) peak = Math.max(peak, value); };
  await sample();
  console.log('[scraper-check] Starting', JSON.stringify({ baselineMiB:mib(peak), limitMiB:limit && limit !== 'max' ? mib(limit) : null, pages:process.env.STEALTH_MAX_PAGES || '3' }));
  const timer = setInterval(() => { sample().catch(() => {}); }, 250);
  timer.unref();
  const browser = createStealthFetcher({startTimeoutMs:120000});
  try {
    for (const url of ['https://example.com', 'https://example.com/product-catalog']) {
      const result = await browser.fetch(url,120000);
      await sample();
      console.log('[scraper-check] Page', JSON.stringify({host:new URL(url).host,status:result.status,bytes:Buffer.byteLength(result.body || ''),peakMiB:mib(peak)}));
    }
  } catch (error) {
    console.error('[scraper-check] Failed:',error.message);
  } finally {
    clearInterval(timer);
    browser.close();
    console.log('[scraper-check] Finished',JSON.stringify({peakMiB:mib(peak),limitMiB:limit && limit !== 'max' ? mib(limit) : null}));
  }
}
