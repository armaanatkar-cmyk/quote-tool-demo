// Material price catalog maintenance. Uses TURSO_DATABASE_URL when set, otherwise the local database.
//   node --env-file-if-exists=.env.local scripts/catalog.mjs status|search <text>|seed [--pages 8]|refresh|backfill
import { createStore } from "../src/store.mjs";
import { indexSource } from "../src/catalog.mjs";
import { createScraper, packInfo } from "../src/scrape.mjs";
import { refreshCatalog } from "../src/refresh.mjs";
import suppliers from "../src/suppliers.json" with { type: "json" };

const MATERIAL = /plywood|\bmdf\b|melamine|lumber|\bwood\b|\btimber\b|cedar|oak|maple|birch|walnut|poplar|pine|veneer|moulding|molding|baseboard|\btrim\b|\bpanel|tread|riser|hinge|drawer slide|cabinet pull|cabinet knob|screw|fastener|shelf pin|bracket|adhesive|glue|epoxy|resin|primer|paint|varnish|polyurethane|shellac|\bstain\b|\bfinish|\boil\b|wood filler|caulk|sandpaper|sanding disc|table leg|c channel|door hardware/i;
const EXCLUDE = /gift card|beanie|t-shirt|\bhat\b|saw blade|router bit|\bmachine\b|\bplaner\b|\bjointer\b|\bchisel\b|woodturning|pen blank|bowl blank|turning blank|\bcourse\b|\bclass\b|\bworkshop\b|table saw|band saw|bandsaw|air cleaner|filter|dust collect|router table|wood lathe|lathe|sander|drill press|sharpen|epoxy table(?! leg)|charcuterie|cutting board|serving board|\bsticker\b|\bhoodie\b/i;
const FURNITURE = /chair|stool|sofa|bookcase|sideboard|restaurant|charcuterie|cutting board|serving board/i;
const relevant = (title, type = "") => MATERIAL.test(`${title} ${type}`) && !EXCLUDE.test(title) && !(FURNITURE.test(title) && !/leg|base|hardware|bracket/i.test(title));
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function shopifySource(root, supplier, product, currency) {
  const url = `${root}/products/${product.handle}`;
  const offers = (product.variants ?? []).slice(0, 30).flatMap((variant) => {
    const price = Number(variant.price);
    if (!(price > 0 && price <= 100000)) return [];
    const name = variant.title || "Default";
    return [{ name, productName: product.title, price, currency, sku: variant.sku ?? null, url: `${url}?variant=${variant.id}`, availability: variant.available === true ? "InStock" : variant.available === false ? "OutOfStock" : "unknown", method: "shopify-products-and-cart", ...packInfo(`${product.title} ${name}`) }];
  });
  if (!offers.length) return null;
  return { url, title: product.title, text: JSON.stringify({ product: product.title, offers }), fetchedAt: new Date().toISOString(), collector: "web", supplierName: supplier, priceScope: "online", storeId: null, region: "Canada online; Vancouver pickup, stock and delivery unconfirmed", offers };
}

async function seed(store, pages) {
  const scraper = createScraper({ budgetMs: 6 * 3600000 });
  let saved = 0;
  const save = async (source) => { await store.saveSource(indexSource(source)); if (++saved % 100 === 0) console.log(JSON.stringify({ savedSources: saved })); };
  for (const supplier of suppliers) {
    const root = supplier.url.replace(/\/$/, "");
    try {
      if (supplier.catalog === "shopify") {
        const { data: cart } = await scraper.fetchJson(`${root}/cart.js`);
        if (cart.currency !== "CAD") throw Error("CAD presentment currency not confirmed");
        const seen = new Set();
        for (let page = 1; page <= Math.min(15, pages); page++) {
          const products = (await scraper.fetchJson(`${root}/products.json?limit=100&page=${page}`)).data.products ?? [];
          const fresh = products.filter((p) => !seen.has(p.id));
          if (!fresh.length) break;
          for (const product of fresh) {
            seen.add(product.id);
            const source = relevant(product.title ?? "", product.product_type) && shopifySource(root, supplier.name, product, cart.currency);
            if (source) await save(source);
          }
          if (products.length < 100) break;
          await pause(350);
        }
      } else if (supplier.catalog === "woocommerce") {
        const seen = new Set();
        for (const term of ["wood glue", "wood screw", "cabinet hinge", "drawer slide", "wood finish", "wood stain", "sandpaper", "wood filler", "plywood", "mdf"]) {
          const { data } = await scraper.fetchJson(`${root}/wp-json/wc/store/v1/products?search=${encodeURIComponent(term)}&per_page=30`);
          for (const product of Array.isArray(data) ? data : []) {
            if (seen.has(product.id) || !relevant(product.name ?? "")) continue;
            seen.add(product.id);
            const source = await scraper.wooSource(root, supplier.name, product);
            if (source) await save(source);
          }
          await pause(300);
        }
      } else continue;
      console.error(JSON.stringify({ supplier: supplier.name, savedSources: saved }));
    } catch (error) { console.error(JSON.stringify({ supplier: supplier.name, error: String(error.message).slice(0, 180) })); }
  }
  return saved;
}

const store = await createStore();
const command = process.argv[2] ?? "status";
try {
  if (command === "seed") {
    const pagesFlag = process.argv.indexOf("--pages");
    const savedSources = await seed(store, pagesFlag > 0 ? Number(process.argv[pagesFlag + 1]) : 8);
    console.log(JSON.stringify({ savedSources, ...(await store.materialStats()) }, null, 2));
  } else if (command === "refresh") console.log(JSON.stringify(await refreshCatalog({ store, limit: 60 }), null, 2));
  else if (command === "search") console.log(JSON.stringify(await store.findMaterials(process.argv.slice(3).join(" "), { includeStale: true }), null, 2));
  else if (command === "backfill") {
    for (const row of await store.db.all("SELECT data FROM sources")) { const source = JSON.parse(row.data); if (source.offers?.length) await store.saveSource(indexSource(source)); }
    console.log(JSON.stringify(await store.materialStats(), null, 2));
  } else console.log(JSON.stringify(await store.materialStats(), null, 2));
} finally { store.close(); }
