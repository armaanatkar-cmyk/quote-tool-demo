import { indexSource } from "./catalog.mjs";
import { scrape } from "./scrape.mjs";
import { CATALOG_MAX_AGE } from "./material-store.mjs";
// Re-read the oldest saved supplier pages so database prices stay current. Bounded per run,
// so a scheduled run finishes well inside one serverless request.
export async function refreshCatalog({ store, collector = scrape, limit = 48, batchSize = 8, now = Date.now() }) {
  const urls = await store.staleSourceUrls(new Date(now - CATALOG_MAX_AGE).toISOString(), limit);
  const started = new Date(now).toISOString();
  let refreshed = 0, failed = 0;
  for (let i = 0; i < urls.length; i += batchSize) {
    const batch = urls.slice(i, i + batchSize);
    try {
      const result = await collector({ queries: [], materialQueries: [], urls: batch });
      for (const page of result.pages ?? []) { await store.saveSource(indexSource(page)); refreshed++; }
      failed += batch.length - (result.pages ?? []).length;
    } catch { failed += batch.length; }
  }
  const stats = await store.materialStats();
  const status = { lastRun: started, finishedAt: new Date().toISOString(), checked: urls.length, refreshed, failed, products: stats.products, freshProducts: stats.freshProducts };
  await store.saveRefreshStatus(status);
  return status;
}
