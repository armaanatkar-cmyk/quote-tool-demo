// Bounded public-web collection: search, supplier catalog APIs and product pages. JSON in, JSON out.
import { lookup as dnsLookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";
import { parse } from "node-html-parser";
import suppliers from "./suppliers.json" with { type: "json" };
import { createStealthFetcher, stealthEnabled } from "./stealth.mjs";
import { pagePriceOffers } from "./page-prices.mjs";

const PAGE_BUDGET = 16;
const MAX_BYTES = 4_000_000;
const HEADERS = {
  "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36",
  Accept: "text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8",
  "Accept-Language": "en-CA,en;q=0.9",
};

const blocked = new BlockList();
for (const [net, prefix] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4]]) blocked.addSubnet(net, prefix, "ipv4");
for (const [net, prefix] of [["::", 128], ["::1", 128], ["fc00::", 7], ["fe80::", 10], ["ff00::", 8], ["2001:db8::", 32], ["64:ff9b::", 96], ["100::", 64]]) blocked.addSubnet(net, prefix, "ipv6");
export function isPublicAddress(address) {
  const mapped = address.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i)?.[1];
  if (mapped) return isPublicAddress(mapped);
  const family = isIP(address);
  return family !== 0 && !blocked.check(address, family === 4 ? "ipv4" : "ipv6");
}

const host = (url) => { try { return new URL(url).hostname; } catch { return ""; } };
// Product pages: /product(s)/ and /p/ (most stores), /dp/ (Amazon), /pdp/ (Canadian Tire).
const PRODUCT_PATH = /\/(?:products?|p|dp|pdp)\/[^/]+/;
const isProductPath = (url) => PRODUCT_PATH.test(pathOf(url));
const pathOf = (url) => { try { return new URL(url).pathname; } catch { return ""; } };
const join = (base, href) => { try { return new URL(href, base).href; } catch { return ""; } };
const words = (text) => new Set(String(text).toLowerCase().match(/[a-z]{3,}/g) ?? []);
const overlap = (a, b) => [...a].filter((w) => b.has(w)).length;
const unique = (list) => [...new Set(list)];
const textOf = (node) => {
  const parts = [];
  const walk = (n) => { if (n.nodeType === 3) parts.push(n.text); else n.childNodes?.forEach(walk); };
  walk(node);
  return parts.join(" ").split(/\s+/).filter(Boolean).join(" ");
};
async function pool(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) { const i = next++; results[i] = await fn(items[i]); }
  }));
  return results;
}

export function packInfo(name) {
  const match = name.match(/(?:pack of|box of|set of|set\/)\s*(\d+)|(\d+)\s*[- ]?(?:pack|pk|ct|count|piece pack|piece set|piece box|pcs)\b/i);
  const size = match ? Number(match[1] ?? match[2]) : null;
  const unit = size && size > 1 ? "pack" : /board.?foot|board.?feet|bdft|bdft?/i.test(name) ? "board foot" : /linear.?foot|linear.?feet|per lf\b/i.test(name) ? "linear foot" : null;
  return { packSize: size, purchaseUnit: unit };
}

export function productOffers(scripts, baseUrl) {
  const offers = [];
  const visit = (node, product = null) => {
    if (Array.isArray(node)) { for (const child of node) visit(child, product); return; }
    if (!node || typeof node !== "object") return;
    const kind = node["@type"] ?? [];
    const kinds = typeof kind === "string" ? [kind] : Array.isArray(kind) ? kind : [];
    if (kinds.includes("Product") || kinds.includes("ProductGroup")) product = node;
    if ((kinds.includes("Offer") || !kinds.length) && product && node.price != null) {
      const price = Number(node.price);
      const url = join(baseUrl, node.url || product.url || baseUrl);
      if (!Number.isFinite(price) || price <= 0 || host(url) !== host(baseUrl)) return;
      const name = node.name || product.name || "Product";
      offers.push({ name, productName: product.name ?? "Product", price, currency: node.priceCurrency || node.priceSpecification?.priceCurrency || "unknown", url, sku: node.sku || product.sku || null, availability: node.availability ?? "unknown", method: "product-jsonld", ...packInfo(`${name} ${product.name ?? ""}`) });
    }
    // AggregateOffer low/high ranges are never prices; recurse only actual product/offer structures.
    for (const key of ["@graph", "offers", "hasVariant", "itemOffered"]) if (key in node) visit(node[key], product);
  };
  for (const raw of scripts) { try { visit(JSON.parse(raw)); } catch {} }
  const seen = new Map();
  for (const offer of offers) { const key = `${offer.url}|${offer.price}|${offer.currency}`; if (!seen.has(key)) seen.set(key, offer); }
  return [...seen.values()].slice(0, 30);
}

export function productLinks(root, baseUrl) {
  const links = new Map();
  for (const anchor of root.querySelectorAll("a[href]")) {
    const url = join(baseUrl, anchor.getAttribute("href") ?? "").split("#")[0];
    if (!url || host(url) !== host(baseUrl) || !isProductPath(url)) continue;
    if (pathOf(url).replace(/\/$/, "") === pathOf(baseUrl).replace(/\/$/, "")) continue;
    if (!links.has(url)) links.set(url, { url, title: textOf(anchor).slice(0, 180) });
  }
  return [...links.values()].slice(0, 60);
}

export function wooProductOffersFrom(root, product) {
  const prices = product.prices ?? {};
  if (prices.currency_code !== "CAD" || prices.price_range) return [];
  const minor = Number.parseInt(prices.currency_minor_unit ?? 2, 10);
  const price = Number.parseInt(prices.price, 10) / 10 ** minor;
  if (!(minor >= 0 && minor <= 3) || !(price > 0 && price <= 100000)) return [];
  const title = product.name ?? "Product", variant = product.variation || "Default";
  let url = product.permalink || `${root}/product/${product.slug ?? ""}`;
  if (host(url) !== host(root)) return [];
  if (product.type === "variation" && !url.includes("variation_id=")) url += (url.includes("?") ? "&" : "?") + "variation_id=" + product.id;
  return [{ name: variant, productName: title, price, currency: "CAD", url, sku: product.sku ?? null, availability: product.is_in_stock === true ? "InStock" : product.is_in_stock === false ? "OutOfStock" : "unknown", method: "woocommerce-store-api", dataUrl: `${root}/wp-json/wc/store/v1/products/${product.id}`, ...packInfo(`${title} ${variant}`) }];
}

// Bing wraps results as bing.com/ck/a?...&u=a1<base64url of the target>.
export function bingTarget(href) {
  try {
    const url = new URL(href, "https://www.bing.com");
    if (!/bing\.com$/.test(url.hostname) || !url.pathname.startsWith("/ck/")) return url.href;
    const encoded = url.searchParams.get("u")?.replace(/^a1/, "");
    return encoded ? Buffer.from(encoded.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8") : "";
  } catch { return ""; }
}

const region = "Canada online; Vancouver store price, stock and delivery unconfirmed";
// Sites that just blocked us are skipped for a while instead of costing a slow attempt every time.
const BLOCK_MS = 30 * 60 * 1000;
const BLOCKED_STATUS = new Set([202, 401, 403, 429, 503]);

// With `stealth` (local installs), every search and web page is read in Scrapling's disguised browser
// first; a plain request is the backup if the browser itself fails. Store JSON APIs stay plain requests.
export function createScraper({ httpFetch = globalThis.fetch, lookup = dnsLookup, budgetMs = 60000, stealth = null, blockedHosts = new Map() } = {}) {
  let deadline = Infinity;
  // Hosts that cap outgoing fetches per request (Cloudflare Workers Free: 50, shared with the AI calls)
  // set FETCH_LIMIT. A quote's research batches share one deadline, so that deadline names the budget.
  const fetchLimit = Number(process.env.FETCH_LIMIT) || Infinity;
  const fetchBudget = { key: null, used: 0 };
  // Resolving a name can itself be a network call on some hosts; repeat lookups for the same site reuse
  // the answer for 5 minutes. The cached addresses are still checked as public on every use.
  const rawLookup = lookup, dnsCache = new Map();
  lookup = async (name, options) => {
    const hit = dnsCache.get(name);
    if (hit && hit.until > Date.now()) return hit.addresses;
    const addresses = await rawLookup(name, options);
    dnsCache.set(name, { addresses, until: Date.now() + 300000 });
    return addresses;
  };
  const limitedFetch = (...args) => {
    if (fetchBudget.used >= fetchLimit) throw Error("Research fetch budget reached; some prices remain unconfirmed");
    fetchBudget.used++;
    return httpFetch(...args);
  };
  const markBlocked = (url) => blockedHosts.set(host(url), Date.now() + BLOCK_MS);
  const isBlocked = (url) => (blockedHosts.get(host(url)) ?? 0) > Date.now();
  let supplierErrors = [];

  async function validateUrl(url) {
    let parsed;
    try { parsed = new URL(url); } catch { throw Error("Only public HTTP(S) pages are supported"); }
    if (!["http:", "https:"].includes(parsed.protocol) || !parsed.hostname || parsed.username || parsed.password || !["", "80", "443"].includes(parsed.port)) throw Error("Only public HTTP(S) pages are supported");
    const name = parsed.hostname.replace(/^\[|\]$/g, "");
    // Workers cannot reach private networks, and node:dns there is a network call (DNS over HTTPS) that
    // would use up the per-request fetch allowance; named hosts skip it, IP literals are still checked.
    if (process.env.CLOUDFLARE && !isIP(name)) {
      if (/^localhost$|\.(?:local|localhost|internal|lan|home|corp)$/i.test(name) || !name.includes(".")) throw Error("Private or local addresses are not allowed");
      return url;
    }
    const addresses = isIP(name) ? [{ address: name }] : await lookup(name, { all: true }).catch(() => { throw Error("Address not found"); });
    if (!addresses.length || addresses.some((a) => !isPublicAddress(a.address))) throw Error("Private or local addresses are not allowed");
    return url;
  }

  async function fetchPage(url, { direct = false } = {}) {
    if (isBlocked(url)) throw Error(`Skipped: ${host(url)} blocked automated access in the last 30 minutes`);
    if (stealth && !direct) {
      await validateUrl(url);
      const remaining = deadline - Date.now();
      if (remaining <= 0) throw Error("Research time budget reached; some prices remain unconfirmed");
      const page = await stealth.fetch(url, Math.min(60000, remaining)).catch((error) => ({ error }));
      if (!page.error) {
        await validateUrl(page.url);
        if (BLOCKED_STATUS.has(page.status) || /\/blocked\b|captcha|validate\.perfdrive|_Incapsula/i.test(page.url)) { markBlocked(url); throw Error(`HTTP ${page.status} (stealth browser)`); }
        if (page.status !== 200) throw Error(`HTTP ${page.status} (stealth browser)`);
        return { body: page.body, url: page.url, stealth: true };
      }
      // The browser failed (crash, timeout): fall through to a plain request.
    }
    for (let hop = 0; hop < 4; hop++) {
      await validateUrl(url);
      const remaining = deadline - Date.now();
      if (remaining <= 0) throw Error("Research time budget reached; some prices remain unconfirmed");
      const response = await limitedFetch(url, { headers: HEADERS, redirect: "manual", signal: AbortSignal.timeout(Math.max(1000, Math.min(12000, remaining))) });
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        const location = response.headers.get("location");
        if (!location) throw Error("Redirect without destination");
        url = join(url, location);
        continue;
      }
      if (BLOCKED_STATUS.has(response.status)) markBlocked(url);
      if (response.status !== 200) throw Error(`HTTP ${response.status}`);
      if (Number(response.headers.get("content-length") ?? 0) > MAX_BYTES) throw Error("Page exceeds size limit");
      const body = await response.text();
      if (body.length > MAX_BYTES) throw Error("Page exceeds size limit");
      return { body, url };
    }
    throw Error("Too many redirects");
  }
  const fetchJson = async (url) => { const page = await fetchPage(url, { direct: true }); return { data: JSON.parse(page.body), url: page.url }; };

  // Search engines in order; one that blocks us is skipped (see blockedHosts) and the next is tried.
  const engines = [
    { url: (q) => "https://lite.duckduckgo.com/lite/?q=" + encodeURIComponent(q), links: (root) => root.querySelectorAll("a").map((a) => {
      const href = a.getAttribute("href") ?? "";
      return href.includes("uddg=") ? new URL(href, "https://lite.duckduckgo.com").searchParams.get("uddg") ?? "" : href;
    }) },
    { url: (q) => "https://www.bing.com/search?setlang=en-CA&cc=CA&q=" + encodeURIComponent(q), links: (root) => root.querySelectorAll("li.b_algo h2 a").map((a) => bingTarget(a.getAttribute("href") ?? "")) },
  ];
  async function discover(query) {
    let lastError = null;
    for (const engine of engines) {
      try {
        const page = await fetchPage(engine.url(query));
        const links = [];
        for (const href of engine.links(parse(page.body))) {
          const h = host(href);
          if (href.startsWith("https://") && !/duckduckgo\.|bing\.|microsoft\.|youtube\./.test(h) && !links.includes(href)) links.push(href);
        }
        if (links.length) return links.slice(0, 3);
      } catch (error) { lastError = error; }
    }
    throw Error(lastError ? `Web search unavailable (${String(lastError.message).slice(0, 80)}); checking supplier catalogs instead.` : "General web search was unavailable; checking supplier catalogs instead.");
  }


  async function supplierSearch(query) {
    // Search supplier catalogs directly when a general search engine is unavailable.
    const categories = [["wood filler", /filler/i], ["plywood", /plywood/i], ["mdf", /\bmdf\b/i], ["hinge", /hinge/i], ["drawer slide", /drawer.*slide/i], ["cabinet pull", /pull|knob/i], ["slat", /slat|acoustic/i], ["stair tread", /tread/i], ["wood glue", /glue|adhesive/i], ["primer", /primer|paint/i], ["finish", /varnish|polyurethane|finish|stain/i], ["screw", /screw|fastener/i], ["cedar", /cedar/i], ["oak", /oak/i], ["maple", /maple/i], ["lumber", /lumber|board|timber/i], ["sandpaper", /sandpaper|sanding/i]];
    let term = categories.find(([, pattern]) => pattern.test(query))?.[0] ?? query.replace(/[^a-zA-Z0-9 /-]/g, " ").slice(0, 80);
    term = query.match(/\b(titebond|blum|lepage|varathane|osmo|dap|fastcap)\b/i)?.[1] ?? term;
    const termWords = term.toLowerCase().split(/\s+/).filter(Boolean);
    const links = [];
    for (const supplier of suppliers) {
      try {
        const root = supplier.url.replace(/\/$/, "");
        if (supplier.catalog === "shopify") {
          const { data, url: final } = await fetchJson(`${root}/search/suggest.json?q=${encodeURIComponent(term)}&resources[type]=product&resources[limit]=6`);
          for (const product of data?.resources?.results?.products ?? []) {
            const searchText = [product.title ?? "", product.type ?? "", String(product.tags ?? [])].join(" ").toLowerCase();
            if (!termWords.some((w) => searchText.includes(w))) continue;
            const url = join(final, product.url ?? "");
            if (!url || host(url) !== host(final)) continue;
            const clean = url.split(/[?#]/)[0];
            if (!links.includes(clean)) links.push(clean);
          }
        } else if (supplier.catalog === "woocommerce") {
          const { data } = await fetchJson(`${root}/wp-json/wc/store/v1/products?search=${encodeURIComponent(term)}&per_page=6`);
          for (const product of Array.isArray(data) ? data : []) {
            const url = product.permalink ?? "";
            if (host(url) === host(root) && !links.includes(url)) links.push(url);
          }
        } else if (supplier.search) {
          const page = await fetchPage(root + supplier.search.replace("{query}", encodeURIComponent(term)));
          for (const match of productLinks(parse(page.body), page.url))
            if (termWords.some((w) => `${match.title} ${match.url}`.toLowerCase().includes(w)) && !links.includes(match.url)) links.push(match.url);
        }
        if (links.length >= 12) return links.slice(0, 12);
      } catch (error) { supplierErrors.push({ supplier: supplier.name, query, error: String(error.message).slice(0, 150) }); }
    }
    const tokens = words(query);
    for (const w of ["price", "canada", "cad", "supplier"]) tokens.delete(w);
    return links.map((url, i) => ({ url, i, score: overlap(tokens, words(url)) })).sort((a, b) => b.score - a.score || a.i - b.i).map((x) => x.url).slice(0, 6);
  }

  async function shopifyOffers(baseUrl, html) {
    const parsed = new URL(baseUrl);
    const productPath = parsed.pathname.match(/^(.*?\/products\/[^/]+)/)?.[1];
    if (!productPath || !/Shopify|cdn\.shopify\.com/.test(html)) return [];
    // Both public endpoints use the same presentment currency; never infer CAD from a .ca URL.
    const origin = parsed.origin;
    const { data } = await fetchJson(`${origin}${productPath}.js`);
    const { data: cart } = await fetchJson(`${origin}${productPath.split("/products/")[0]}/cart.js`);
    return (data.variants ?? []).slice(0, 30).flatMap((variant) => {
      const cents = variant.price;
      if (typeof cents !== "number" || cents <= 0) return [];
      const name = variant.title ?? "Default";
      return [{ name, productName: data.title ?? "Product", sku: variant.sku ?? null, price: cents / 100, currency: cart.currency || "unknown", url: `${origin}${productPath}?variant=${variant.id}`, availability: variant.available === true ? "InStock" : variant.available === false ? "OutOfStock" : "unknown", method: "shopify-product-and-cart", dataUrl: `${origin}${productPath}.js`, ...packInfo(`${name} ${data.title ?? ""}`) }];
    });
  }

  async function wooProductOffers(root, product) {
    if (product.type !== "variable") return wooProductOffersFrom(root, product);
    const records = [];
    for (const variation of (product.variations ?? []).slice(0, 20)) {
      try { records.push(...await wooProductOffers(root, (await fetchJson(`${root}/wp-json/wc/store/v1/products/${variation.id}`)).data)); } catch {}
    }
    return records;
  }
  async function wooSource(root, supplier, product) {
    const offers = await wooProductOffers(root, product);
    if (!offers.length) return null;
    return { url: product.permalink, title: product.name, text: JSON.stringify({ product: product.name, offers }), fetchedAt: new Date().toISOString(), collector: "web", supplierName: supplier, priceScope: "online", storeId: null, region, offers };
  }

  function metaOffer(root, baseUrl, title) {
    // A single exact product metadata pair is useful; a category/search price is not.
    if (!isProductPath(baseUrl)) return [];
    const amount = root.querySelector('meta[property="product:price:amount"]')?.getAttribute("content");
    const currency = root.querySelector('meta[property="product:price:currency"]')?.getAttribute("content");
    const price = Number(amount);
    if (!amount || !currency || !Number.isFinite(price) || price <= 0) return [];
    return [{ name: title, productName: title, price, currency: currency.toUpperCase(), url: baseUrl, availability: "unknown", method: "product-price-meta", ...packInfo(title) }];
  }

  async function collect(url) {
    try {
      const woo = suppliers.find((s) => s.catalog === "woocommerce" && host(url) === host(s.url) && pathOf(url).includes("/product/"));
      if (woo) {
        const root = woo.url.replace(/\/$/, ""), slug = pathOf(url).replace(/\/$/, "").split("/").at(-1);
        const { data } = await fetchJson(`${root}/wp-json/wc/store/v1/products?slug=${encodeURIComponent(slug)}`);
        if (Array.isArray(data) && data.length) { const source = await wooSource(root, woo.name, data[0]); if (source) return source; }
      }
      const page = await fetchPage(url);
      const collector = page.stealth ? "scrapling-stealth" : "web";
      const final = page.url;
      const root = parse(page.body);
      const title = root.querySelector("title")?.text.trim() || final;
      // Preserve JSON-LD product offers as well as rendered text for exact-price extraction.
      const scripts = root.querySelectorAll('script[type="application/ld+json"]').map((s) => s.rawText);
      const structured = scripts.join(" ").slice(0, 12000);
      const links = productLinks(root, final);
      for (const tag of root.querySelectorAll("script,style,nav,footer,header,noscript")) tag.remove();
      const content = textOf(root);
      if (content.length < 80) throw Error("No readable content; page may require JavaScript");
      if (/verify you are human|access denied|captcha|unusual traffic|robot check/.test(content.slice(0, 2000).toLowerCase())) { markBlocked(final); throw Error("Page blocked automated access"); }
      let offers = productOffers(scripts, final);
      if (!offers.length) offers = metaOffer(root, final, title);
      if (!offers.length) offers = pagePriceOffers(root, final, title, { packInfo, isProductPath });
      const extractionNotes = [];
      if (pathOf(final).includes("/products/") && page.body.includes("Shopify")) {
        try { const api = await shopifyOffers(final, page.body); if (api.length) offers = api; }
        catch { extractionNotes.push("Variant API unavailable; retained page offers"); }
      }
      return { url: final, title, text: `${structured} ${content}`.slice(0, 20000), fetchedAt: new Date().toISOString(), collector, priceScope: "online", storeId: null, region, supplierName: suppliers.find((s) => host(s.url) === host(final))?.name ?? host(final), offers, content: content.slice(0, 14000), productLinks: links, extractionNotes };
    } catch (error) { return { url, error: String(error.message).slice(0, 200) }; }
  }

  async function run(request) {
    deadline = request.deadlineAt ?? Date.now() + budgetMs;
    if (fetchBudget.key !== deadline) { fetchBudget.key = deadline; fetchBudget.used = 0; }
    supplierErrors = [];
    const errors = [];
    const direct = unique(request.urls ?? []).slice(0, 8);
    const materials = (request.materialQueries ?? []).slice(0, 6);
    const queries = unique([...materials, ...(request.queries ?? []).slice(0, 2)]).slice(0, 8);
    const search = async (query) => { try { return { query, urls: await discover(query) }; } catch (error) { return { query, error: String(error.message).slice(0, 200) }; } };
    const searches = await pool(queries, 4, search);
    errors.push(...searches.filter((r) => r.error));
    // Round-robin results: do not let the first broad query consume the entire page budget.
    let urls = [...direct];
    for (let rank = 0; rank < 2; rank++) for (const result of searches) if ((result.urls?.length ?? 0) > rank) urls.push(result.urls[rank]);
    urls = unique(urls).slice(0, 10);
    const results = await pool(urls, 4, collect);
    // A category is a discovery page, not a price. Follow relevant exact product links.
    const tokens = words(materials.join(" "));
    for (const w of ["canada", "price", "product", "site", "homedepot", "https", "www", "com"]) tokens.delete(w);
    const follow = [];
    for (const page of results) {
      if (page.error || page.offers?.length || isProductPath(page.url)) continue;
      const ranked = (page.productLinks ?? []).map((r, i) => ({ r, i, score: overlap(tokens, words(`${r.title} ${r.url}`)) })).sort((a, b) => b.score - a.score || a.i - b.i);
      follow.push(...ranked.slice(0, 2).map((x) => x.r.url));
    }
    const followed = unique(follow).filter((url) => !urls.includes(url)).slice(0, 2);
    results.push(...await pool(followed, 4, collect));
    const visited = new Set([...urls, ...followed]);
    const unresolved = materials.filter((query) => {
      const domains = new Set((searches.find((r) => r.query === query)?.urls ?? []).map(host));
      return !results.some((r) => r.offers?.length && domains.has(host(r.url)));
    });
    const supplierResults = results.length < PAGE_BUDGET ? await pool(unresolved.slice(0, 6), 4, supplierSearch) : [];
    const supplierUrls = [];
    for (let rank = 0; rank < 6; rank++) for (const group of supplierResults) if (group.length > rank && !visited.has(group[rank])) supplierUrls.push(group[rank]);
    const supplierPages = unique(supplierUrls.slice(0, Math.max(0, PAGE_BUDGET - results.length)));
    results.push(...await pool(supplierPages, 4, collect));
    supplierPages.forEach((url) => visited.add(url));
    // A final search alternative is useful only if there is still page budget and no catalog price.
    const fallbackQueries = results.length < PAGE_BUDGET ? unresolved.slice(0, 6).filter((_, i) => !supplierResults[i]?.length).map((q) => q + " -site:homedepot.ca -site:homedepot.com -site:amazon.ca -site:ebay.ca").slice(0, 2) : [];
    const fallbackSearches = await pool(fallbackQueries, 4, search);
    errors.push(...fallbackSearches.filter((r) => r.error));
    const fallback = unique(fallbackSearches.flatMap((r) => (r.urls ?? []).slice(0, 2)).filter((url) => !visited.has(url))).slice(0, Math.max(0, PAGE_BUDGET - results.length));
    results.push(...await pool(fallback, 4, collect));
    return { pages: results.filter((r) => !r.error), errors: [...errors, ...results.filter((r) => r.error), ...supplierErrors.slice(0, 20)] };
  }

  return { validateUrl, fetchPage, discover, supplierSearch, shopifyOffers, wooProductOffers, wooSource, collect, run, fetchJson };
}

// Local installs with Scrapling read pages in the stealth browser, with more time since each page takes seconds.
const researchBudgetMs = stealthEnabled() ? 150000 : 60000;
const defaultScraper = createScraper(stealthEnabled() ? { stealth: createStealthFetcher(), budgetMs: researchBudgetMs } : {});
export const scrape = (request) => defaultScraper.run(request).catch((error) => ({ pages: [], errors: [{ error: String(error.message).slice(0, 200) }] }));
// The whole quote shares one research budget, however many batches it takes (see research.mjs).
scrape.budgetMs = researchBudgetMs;
