import { createHash, createHmac, timingSafeEqual } from "node:crypto";

const COOKIE = "nm_session";
const MAX_AGE = 30 * 24 * 3600; // seconds
const digest = (value) => createHash("sha256").update(value).digest();
const equal = (a, b) => timingSafeEqual(digest(a), digest(b));

/**
 * Single-workspace sign-in. Set APP_PASSWORD to require it; it is required on Vercel.
 * Sessions are signed cookies, so no session table is needed. Changing APP_PASSWORD (or
 * SESSION_SECRET) signs everyone out.
 */
export function createAuth({ password = process.env.APP_PASSWORD, secret = process.env.SESSION_SECRET, hosted = Boolean(process.env.VERCEL || process.env.RENDER || process.env.CLOUDFLARE) } = {}) {
  const required = Boolean(password);
  const key = digest(`demoshop-session|${secret ?? ""}|${password ?? ""}`);
  const sign = (expires) => createHmac("sha256", key).update(String(expires)).digest("base64url");
  const failures = new Map();

  const cookies = (req) => Object.fromEntries((req.headers.cookie ?? "").split(";").map((part) => part.trim().split("=")).filter(([k]) => k).map(([k, ...v]) => [k, v.join("=")]));
  const secure = (req) => req.headers["x-forwarded-proto"] === "https" || hosted;
  const setCookie = (req, res, value, maxAge) =>
    res.setHeader("Set-Cookie", `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure(req) ? "; Secure" : ""}`);
  const json = (res, status, value) => { res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" }); res.end(JSON.stringify(value)); };

  return {
    required,
    // Never run a hosted copy without a password: the data and AI credits would be public.
    configured: required || !hosted,
    check(req) {
      if (!required) return true;
      const [expires, signature] = (cookies(req)[COOKIE] ?? "").split(".");
      return Number(expires) > Date.now() / 1000 && Boolean(signature) && equal(signature, sign(expires));
    },
    cronAllowed(req) {
      const token = process.env.CRON_SECRET;
      return Boolean(token) && equal(req.headers.authorization ?? "", `Bearer ${token}`);
    },
    async login(req, res, body) {
      if (!required) return json(res, 200, { authenticated: true });
      const ip = String(req.headers["x-forwarded-for"] ?? req.socket?.remoteAddress ?? "").split(",")[0].trim();
      const recent = (failures.get(ip) ?? []).filter((t) => Date.now() - t < 15 * 60000);
      if (recent.length >= 10) return json(res, 429, { error: "Too many attempts. Try again in 15 minutes." });
      if (typeof body?.password !== "string" || !equal(body.password, password)) {
        failures.set(ip, [...recent, Date.now()]);
        await new Promise((resolve) => setTimeout(resolve, 400));
        return json(res, 401, { error: "That password isn’t right." });
      }
      failures.delete(ip);
      const expires = Math.floor(Date.now() / 1000) + MAX_AGE;
      setCookie(req, res, `${expires}.${sign(expires)}`, MAX_AGE);
      return json(res, 200, { authenticated: true });
    },
    logout(req, res) {
      setCookie(req, res, "", 0);
      return json(res, 200, { authenticated: false });
    },
  };
}
