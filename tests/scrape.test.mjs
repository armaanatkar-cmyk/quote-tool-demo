import { test } from "node:test";
import assert from "node:assert/strict";
import { bingTarget, createScraper, isPublicAddress, packInfo, productOffers, wooProductOffersFrom } from "../src/scrape.mjs";
import { parse } from "node-html-parser";
import { pagePriceOffers } from "../src/page-prices.mjs";

const publicDns = async () => [{ address: "93.184.216.34" }];
const reply = (body, { status = 200, headers = {} } = {}) => new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers });

test("private, local and credentialed URLs are rejected before fetching", async () => {
  const scraper = createScraper({ lookup: publicDns, httpFetch: () => assert.fail("must not fetch") });
  for (const url of ["file:///etc/passwd", "http://localhost", "http://127.0.0.1", "http://[::1]", "http://169.254.169.254", "http://user:pass@example.com", "http://example.com:8080", "http://[::ffff:10.0.0.1]"]) {
    await assert.rejects(() => (url === "http://localhost" ? createScraper({ lookup: async () => [{ address: "127.0.0.1" }] }) : scraper).validateUrl(url), undefined, url);
  }
  await assert.rejects(() => createScraper({ lookup: async () => [{ address: "10.0.0.1" }] }).validateUrl("https://example.com"));
  assert.equal(isPublicAddress("8.8.8.8"), true);
  assert.equal(isPublicAddress("192.168.1.4"), false);
});

test("redirect destinations are validated too", async () => {
  const scraper = createScraper({ lookup: publicDns, httpFetch: async () => reply("", { status: 302, headers: { location: "http://127.0.0.1/admin" } }) });
  await assert.rejects(() => scraper.fetchPage("https://example.com"), /Private or local/);
});

test("failed pages are reported, never turned into prices", async () => {
  const scraper = createScraper({ lookup: publicDns, httpFetch: async () => reply("denied", { status: 403 }) });
  const result = await scraper.run({ urls: ["https://example.com/products/oak"] });
  assert.deepEqual(result.pages, []);
  assert.equal(result.errors[0].error, "HTTP 403");
});

test("product JSON-LD keeps exact variant currency and price; ranges are ignored", () => {
  const offers = productOffers(['{"@type":"Product","name":"Oak panels","offers":[{"priceCurrency":"CAD","price":249.99,"url":"https://example.com/products/oak?variant=1","name":"240cm natural"},{"priceCurrency":"CAD","price":269.99,"url":"https://example.com/products/oak?variant=2","name":"240cm oiled"}]}'], "https://example.com/products/oak");
  assert.equal(offers.length, 2);
  assert.equal(offers[1].price, 269.99);
  assert.equal(offers[0].currency, "CAD");
  assert.equal(offers[0].url, "https://example.com/products/oak?variant=1");
  assert.equal(offers[0].method, "product-jsonld");
  const group = productOffers(['{"@type":"ProductGroup","name":"Oak panel","hasVariant":[{"@type":"Product","name":"Oak 8 ft","offers":{"@type":"Offer","price":249.99,"priceCurrency":"CAD","availability":"https://schema.org/InStock","sku":"OAK8"}},{"@type":"Product","name":"Oak sample","offers":{"@type":"AggregateOffer","lowPrice":1,"highPrice":99,"priceCurrency":"CAD"}}]}'], "https://example.com/products/oak");
  assert.equal(group.length, 1);
  assert.equal(group[0].sku, "OAK8");
  assert.equal(group[0].productName, "Oak 8 ft");
});

test("pack sizes are explicit", () => {
  assert.equal(packInfo("Hinges 4-pack").packSize, 4);
  assert.equal(packInfo("Pack of 2 panels").purchaseUnit, "pack");
  assert.equal(packInfo("48 inch panel").packSize, null);
});

test("a product page is parsed into text, offers and Shopify variant prices in the cart currency", async () => {
  const html = `<html><head><title>Oak panel</title><script>window.Shopify = {};</script></head><body><nav>Menu</nav><main><h1>Oak panel</h1><p>${"Solid white oak panel for stairs and shelving. ".repeat(4)}</p><a href="/products/other">Other oak</a></main></body></html>`;
  const routes = {
    "https://example.com/products/oak": html,
    "https://example.com/products/oak.js": { title: "Oak panel", variants: [{ id: 123, title: "8ft natural", sku: "OAK8", price: 24999, available: true }, { id: 456, title: "Sample", price: 999, available: false }] },
    "https://example.com/cart.js": { currency: "CAD" },
  };
  const scraper = createScraper({ lookup: publicDns, httpFetch: async (url) => (routes[url] ? reply(routes[url]) : reply("missing", { status: 404 })) });
  const page = await scraper.collect("https://example.com/products/oak");
  assert.equal(page.title, "Oak panel");
  assert.doesNotMatch(page.content, /Menu/);
  assert.match(page.content, /Solid white oak/);
  assert.equal(page.offers[0].price, 249.99);
  assert.equal(page.offers[0].currency, "CAD");
  assert.match(page.offers[0].url, /variant=123/);
  assert.equal(page.offers[1].availability, "OutOfStock");
  assert.deepEqual(page.productLinks.map((l) => l.url), ["https://example.com/products/other"]);
});

test("store search fallback uses product results, not web snippet prices", async () => {
  const scraper = createScraper({ lookup: publicDns, httpFetch: async (url) => url.startsWith("https://woodvault.com/search/suggest.json")
    ? reply({ resources: { results: { products: [{ title: "Blum cabinet hinge", url: "/products/hinge?_pos=1" }, { title: "Unrelated plywood", url: "/products/wood" }] } } })
    : reply("blocked", { status: 403 }) });
  assert.deepEqual(await scraper.supplierSearch("cabinet hinge Canada CAD"), ["https://woodvault.com/products/hinge"]);
});

test("WooCommerce prices use declared minor units and exact variants", async () => {
  const product = { id: 1, type: "simple", name: "Wood glue 16 oz", sku: "GL16", permalink: "https://supplier.ca/product/glue/", is_in_stock: true, prices: { price: "1295", currency_code: "CAD", currency_minor_unit: 2, price_range: null } };
  const offers = wooProductOffersFrom("https://supplier.ca", product);
  assert.equal(offers[0].price, 12.95);
  assert.equal(offers[0].availability, "InStock");
  assert.deepEqual(wooProductOffersFrom("https://supplier.ca", { ...product, prices: { ...product.prices, currency_code: "USD" } }), []);
  assert.deepEqual(wooProductOffersFrom("https://supplier.ca", { ...product, prices: { ...product.prices, price_range: { min_amount: "1295" } } }), []);
  const variant = (id, price, size) => ({ id, type: "variation", name: "Wood glue", variation: "Size: " + size, permalink: "https://supplier.ca/product/glue/", prices: { price, currency_code: "CAD", currency_minor_unit: 2, price_range: null } });
  const variants = { 2: variant(2, "1295", "16 oz"), 3: variant(3, "4995", "1 gallon") };
  const scraper = createScraper({ lookup: publicDns, httpFetch: async (url) => reply(variants[url.split("/").at(-1)]) });
  const all = await scraper.wooProductOffers("https://supplier.ca", { id: 1, type: "variable", variations: [{ id: 2 }, { id: 3 }] });
  assert.deepEqual(all.map((o) => o.price), [12.95, 49.95]);
  assert.match(all[1].url, /variation_id=3/);
});

test("with the stealth browser, pages and searches are read in it first; JSON APIs stay plain requests", async () => {
  const asked = [], plain = [];
  const stealth = { fetch: async (url) => { asked.push(url); return { status: 200, url, body: "<html><title>Cedar 1x2</title></html>" }; } };
  const scraper = createScraper({ lookup: publicDns, httpFetch: async (url) => { plain.push(url); return reply({ ok: true }); }, stealth });
  const page = await scraper.fetchPage("https://www.example-store.ca/p/cedar");
  assert.equal(page.stealth, true);
  assert.match(page.body, /Cedar 1x2/);
  assert.deepEqual((await scraper.fetchJson("https://shop.example.ca/products.json")).data, { ok: true });
  assert.deepEqual(asked, ["https://www.example-store.ca/p/cedar"]);
  assert.deepEqual(plain, ["https://shop.example.ca/products.json"]);
});

test("if the stealth browser fails, a plain request is the backup; a page it reports missing is not retried", async () => {
  let plain = 0;
  const failing = createScraper({ lookup: publicDns, httpFetch: async () => { plain++; return reply("<html>plain</html>"); }, stealth: { fetch: async () => { throw Error("browser crashed"); } } });
  assert.equal((await failing.fetchPage("https://www.example-store.ca/p/a")).body, "<html>plain</html>");
  assert.equal(plain, 1);
  const missing = createScraper({ lookup: publicDns, httpFetch: async () => assert.fail("must not retry a 404"), stealth: { fetch: async (url) => ({ status: 404, url, body: "" }) } });
  await assert.rejects(() => missing.fetchPage("https://www.example-store.ca/p/gone"), /HTTP 404 \(stealth browser\)/);
});

test("the stealth browser never reads private addresses, and is off on Vercel or when switched off", async () => {
  const stealth = { fetch: async () => assert.fail("must validate first") };
  await assert.rejects(() => createScraper({ lookup: async () => [{ address: "10.0.0.5" }], stealth }).fetchPage("https://intranet.example.ca/"), /Private or local/);
  const { stealthEnabled } = await import("../src/stealth.mjs");
  assert.equal(stealthEnabled({ VERCEL: "1" }), false);
  assert.equal(stealthEnabled({ STEALTH_FETCH: "0" }), false);
});

const readers = { packInfo, isProductPath: (url) => /\/(?:products?|p|dp|pdp)\/[^/]+/.test(new URL(url).pathname) };

test("Amazon.ca search results and product pages give CAD offers at the current (not list) price", () => {
  const search = parse(`<div data-component-type="s-search-result"><h2><span>ScotchBlue Painter's Tape, 1.88 in x 60 yd, 2 Rolls</span></h2><a href="/ScotchBlue-Painters-Tape/dp/B000BQ8WUM/ref=sr_1_1">x</a><span class="a-price a-text-price"><span class="a-offscreen">$24.99</span></span><span class="a-price"><span class="a-offscreen">$17.47</span></span></div>`);
  const [offer] = pagePriceOffers(search, "https://www.amazon.ca/s?k=painters+tape", "Amazon", readers);
  assert.equal(offer.price, 17.47);
  assert.equal(offer.currency, "CAD");
  assert.equal(offer.url, "https://www.amazon.ca/ScotchBlue-Painters-Tape/dp/B000BQ8WUM");
  const product = parse(`<span id="productTitle"> 3M Drop Cloth 9 ft x 12 ft </span><div id="corePrice_feature_div"><span class="a-offscreen">$12.98</span></div><div id="availability">In stock</div>`);
  assert.deepEqual(pagePriceOffers(product, "https://www.amazon.ca/dp/B01/", "x", readers).map((o) => [o.name, o.price, o.method]), [["3M Drop Cloth 9 ft x 12 ft", 12.98, "amazon-product-page"]]);
});

test("a single-product page's visible price is read, skipping was/regular prices; category pages give none", () => {
  const page = parse(`<h1>Mastercraft Wood Screws, #8 x 2-in, 100-pk</h1><span class="price-was">$19.99</span><div class="price__value">$12.49</div>`);
  const [offer] = pagePriceOffers(page, "https://www.canadiantire.ca/en/pdp/mastercraft-wood-screws-0611234p.html", "t", readers);
  assert.equal(offer.price, 12.49);
  assert.equal(offer.packSize, 100);
  assert.equal(offer.method, "visible-price");
  assert.deepEqual(pagePriceOffers(page, "https://www.canadiantire.ca/en/cat/screws-123.html", "t", readers), []);
});

test("Bing result links are unwrapped to the real page", () => {
  const target = "https://www.canac.ca/canac/en/2/p/screws/6011077";
  const wrapped = "https://www.bing.com/ck/a?!&&p=abc&u=a1" + Buffer.from(target).toString("base64url") + "&ntb=1";
  assert.equal(bingTarget(wrapped), target);
  assert.equal(bingTarget("https://example.ca/page"), "https://example.ca/page");
});

test("when DuckDuckGo blocks a search, Bing is tried, and the blocked engine is skipped next time", async () => {
  const asked = [];
  const bingHtml = `<ol><li class="b_algo"><h2><a href="https://www.canac.ca/canac/en/2/p/screws/1">Screws</a></h2></li></ol>`;
  const scraper = createScraper({ lookup: publicDns, httpFetch: async (url) => { asked.push(new URL(url).hostname); return url.includes("duckduckgo") ? reply("", { status: 202 }) : reply(bingHtml); } });
  assert.deepEqual(await scraper.discover("wood screws"), ["https://www.canac.ca/canac/en/2/p/screws/1"]);
  assert.deepEqual(await scraper.discover("drop cloth"), ["https://www.canac.ca/canac/en/2/p/screws/1"]);
  assert.deepEqual(asked, ["lite.duckduckgo.com", "www.bing.com", "www.bing.com"]);
});

test("a store that blocked the stealth browser is skipped for the rest of the window", async () => {
  let tries = 0;
  const scraper = createScraper({ lookup: publicDns, httpFetch: async () => assert.fail("no plain retry after a block"), stealth: { fetch: async (url) => { tries++; return { status: 403, url, body: "" }; } } });
  await assert.rejects(() => scraper.fetchPage("https://www.homedepot.ca/product/a"), /HTTP 403/);
  await assert.rejects(() => scraper.fetchPage("https://www.homedepot.ca/product/b"), /Skipped: www.homedepot.ca/);
  assert.equal(tries, 1);
});
