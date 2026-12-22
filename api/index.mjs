// Vercel function: every /api/* and /print/* request is routed here (see vercel.json).
import { waitUntil } from "@vercel/functions";
import { createHandler } from "../src/app.mjs";
import { createStore } from "../src/store.mjs";

// Opened on the first request of each instance and reused; a failed open is retried on the next request.
const store = () => createStore().catch((error) => { console.error("Database unavailable:", error); throw error; });

export default createHandler({ store, background: (promise) => waitUntil(promise.catch(() => {})) });
