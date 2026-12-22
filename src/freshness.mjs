// How long a supplier price stays usable. A web page is checked fresh for 24 hours; a dated store price list
// (like Sample Lumber' PDF) stays usable for PRICE_LIST_MAX_AGE_DAYS and is always shown with its list date.
export const PRICE_LIST_MAX_AGE_DAYS = Number(process.env.PRICE_LIST_MAX_AGE_DAYS) > 0 ? Number(process.env.PRICE_LIST_MAX_AGE_DAYS) : 45;
export const PRICE_LIST_MAX_AGE = PRICE_LIST_MAX_AGE_DAYS * 86400000;
export const WEB_MAX_AGE = 86400000;
export const isPriceList = (source) => Boolean(source?.priceList);
export const maxAgeOf = (source) => (isPriceList(source) ? source.priceList.maxAgeMs ?? PRICE_LIST_MAX_AGE : WEB_MAX_AGE);
export function sourceFresh(source, now = Date.now()) {
  const t = Date.parse(source?.fetchedAt);
  return Number.isFinite(t) && now - t >= 0 && now - t < maxAgeOf(source);
}
export const staleReason = (source) => (isPriceList(source) ? `price list older than ${PRICE_LIST_MAX_AGE_DAYS} days` : "price older than 24 hours");
