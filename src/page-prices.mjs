// Prices read from the rendered page, for stores that don't publish product data (JSON-LD or
// price meta tags): Amazon.ca, Canadian Tire, Canac and similar. Only used when those are missing.

const money = (text) => {
  const m = String(text ?? "").replace(/\s+/g, " ").match(/(?:CA?\$|\$)\s?(\d{1,5}(?:,\d{3})*(?:\.\d{2})?)/);
  if (!m) return null;
  const n = Number(m[1].replace(/,/g, ""));
  return n > 0 && n < 100000 ? n : null;
};
const clean = (text) => String(text ?? "").replace(/\s+/g, " ").trim();
const absolute = (base, href) => { try { return new URL(href, base).href.split("#")[0]; } catch { return ""; } };
const hostOf = (url) => { try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return ""; } };
// A .ca store prices in CAD; elsewhere only an explicit CA$/CAD label counts.
const currencyFor = (url, text = "") => (hostOf(url).endsWith(".ca") || /CA\$|\bCAD\b/.test(text) ? "CAD" : "unknown");

function amazon(root, url, packInfo) {
  const offers = [];
  // Search results: one offer per listed product, current price only (not the struck-through list price).
  for (const card of root.querySelectorAll('[data-component-type="s-search-result"]').slice(0, 12)) {
    const link = card.querySelector('a[href*="/dp/"]')?.getAttribute("href");
    const name = clean(card.querySelector("h2")?.text);
    const priceNode = card.querySelectorAll(".a-price").find((n) => !n.classList.contains("a-text-price"));
    const price = money(priceNode?.querySelector(".a-offscreen")?.text);
    if (!link || !name || !price) continue;
    offers.push({ name, productName: name, price, currency: currencyFor(url), url: absolute(url, link).replace(/\/ref=.*$/, ""), availability: "unknown", method: "amazon-search-result", ...packInfo(name) });
  }
  // Product page.
  const title = clean(root.querySelector("#productTitle")?.text);
  if (title) {
    const selectors = ["#corePrice_feature_div .a-offscreen", "#corePriceDisplay_desktop_feature_div .priceToPay .a-offscreen", ".priceToPay .a-offscreen", "#price_inside_buybox", "#priceblock_ourprice", "#priceblock_dealprice"];
    const price = selectors.map((s) => money(root.querySelector(s)?.text)).find(Boolean);
    const outOfStock = /currently unavailable/i.test(clean(root.querySelector("#availability")?.text));
    if (price) offers.push({ name: title, productName: title, price, currency: currencyFor(url), url: url.replace(/\/ref=.*$/, ""), availability: outOfStock ? "OutOfStock" : "unknown", method: "amazon-product-page", ...packInfo(title) });
  }
  return offers;
}

// Generic single-product page: the product heading plus the first clearly marked price.
function productPage(root, url, title, packInfo) {
  const name = clean(root.querySelector("h1")?.text) || title;
  const micro = root.querySelector('[itemprop="price"]');
  let price = micro ? Number(micro.getAttribute("content")) || money(micro.text) : null;
  if (!price) {
    for (const node of root.querySelectorAll('[class*="price" i], [data-testid*="price" i], [id*="price" i]')) {
      const label = `${node.getAttribute("class") ?? ""} ${node.getAttribute("data-testid") ?? ""} ${node.getAttribute("id") ?? ""}`.toLowerCase();
      if (/was|regular|old|strike|compare|save|saving|per-unit|unit-price/.test(label)) continue;
      const text = clean(node.text);
      if (text.length > 40) continue; // a container of many prices, not one price
      price = money(text);
      if (price) break;
    }
  }
  if (!name || !price) return [];
  return [{ name, productName: name, price, currency: currencyFor(url, root.text.slice(0, 5000)), url, availability: "unknown", method: "visible-price", ...packInfo(name) }];
}

export function pagePriceOffers(root, url, title, { packInfo, isProductPath }) {
  const host = hostOf(url);
  if (/(^|\.)amazon\.ca$/.test(host)) return amazon(root, url, packInfo);
  if (isProductPath(url)) return productPage(root, url, title, packInfo);
  return [];
}
