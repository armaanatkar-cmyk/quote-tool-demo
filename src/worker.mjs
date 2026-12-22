// Cloudflare Worker entry. Static files come from the assets binding (public/); only /api/* and
// /print/* reach this code. The same request handler as the Node server and the Vercel function
// runs here, on D1 for storage.
import http from "node:http";
import { env, waitUntil } from "cloudflare:workers";
import { httpServerHandler } from "cloudflare:node";
import { createHandler } from "./app.mjs";
import { createStore } from "./store.mjs";
import { openD1 } from "./db-d1.mjs";

// Opened on the first request of each isolate and reused; a failed open is retried on the next request.
const store = () => createStore(undefined, { database: openD1(env.DB), skipSchema: true })
  .catch((error) => { console.error("Database unavailable:", error); throw error; });

const handler = createHandler({ store, background: (promise) => waitUntil(promise.catch(() => {})) });
http.createServer((req, res) => handler(req, res)).listen(8080);

export default httpServerHandler({ port: 8080 });
