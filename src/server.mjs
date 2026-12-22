// Local server: the same handler Vercel runs, plus static files from public/.
import http from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { pathToFileURL } from "node:url";
import { createHandler } from "./app.mjs";
import { startInquiryRefresh } from "./inquiries.mjs";
import { createStore } from "./store.mjs";
import { databaseUrl } from "./db.mjs";
import { scheduleBackups } from "./backup.mjs";

const PUBLIC = join(import.meta.dirname, "..", "public");
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".webp": "image/webp", ".ttf": "font/ttf", ".png": "image/png" };
export const SECURITY_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "same-origin",
  "Content-Security-Policy": "default-src 'self'; style-src 'self'; script-src 'self'; connect-src 'self'; font-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
};

async function serveStatic(req, res, pathname) {
  if (req.method !== "GET" && req.method !== "HEAD") return false;
  const file = pathname === "/" ? "index.html" : pathname === "/login" ? "login.html" : normalize(pathname).replace(/^[/\\]+/, "");
  if (file.startsWith("..") || /(^|[/\\])\./.test(file) || !TYPES[extname(file)]) return false;
  try {
    const body = await readFile(join(PUBLIC, file));
    res.writeHead(200, { "Content-Type": TYPES[extname(file)], "Cache-Control": "no-cache", ...SECURITY_HEADERS });
    res.end(req.method === "HEAD" ? undefined : body);
    return true;
  } catch { return false; }
}

// Only answer to this computer's own names, so another website cannot point its address at the app.
const LOCAL_HOST = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i;

export function createApp({ localOnly = false, ...options } = {}) {
  const handler = createHandler(options);
  const server = http.createServer(async (req, res) => {
    let pathname;
    try { ({ pathname } = new URL(req.url, "http://localhost")); }
    catch {
      res.writeHead(400, { "Content-Type": "application/json", ...SECURITY_HEADERS });
      res.end(JSON.stringify({ error: "Invalid request URL." }));
      return;
    }
    // The signed WhatsApp webhook may arrive through a tunnel under another name.
    if (localOnly && pathname !== "/api/webhooks/kapso" && !LOCAL_HOST.test(req.headers.host ?? "")) {
      res.writeHead(403, { "Content-Type": "application/json", ...SECURITY_HEADERS });
      res.end(JSON.stringify({ error: "Host not allowed" }));
      return;
    }
    if (!pathname.startsWith("/api/") && !pathname.startsWith("/print/") && (await serveStatic(req, res, pathname))) return;
    await handler(req, res);
  });
  server.once("listening", () => handler.recoverInterrupted().catch((error) => console.error("Estimate recovery failed:", error)));
  if (options.pollInquiries) server.once("listening", () => startInquiryRefresh(options.store));
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT || process.env.CONDUCTOR_PORT || 3000);
  const host = process.env.HOST || "127.0.0.1";
  const store = createStore();
  if (databaseUrl().startsWith("file:")) store.then(scheduleBackups, () => {});
  // With a password set, a signed-in tunnel is a deliberate choice; without one, stay on local names.
  const localOnly = LOCAL_HOST.test(host) && !process.env.APP_PASSWORD;
  createApp({ store, localOnly, pollInquiries: true }).listen(port, host, () => {
    console.log(`DemoShop: http://localhost:${port}`);
    if (process.env.SCRAPER_MEMORY_CHECK === '1') {
      import('./scraper-memory-check.mjs').then(m => m.checkScraperMemory()).catch(error => console.error('[scraper-check]',error.message));
    }
  });
}
