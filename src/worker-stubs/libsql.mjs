// The Worker stores data in D1 (src/db-d1.mjs); the libSQL client is only used by the Node server.
export function createClient() {
  throw Error("libSQL is not available on Cloudflare Workers; the D1 binding is used instead.");
}
