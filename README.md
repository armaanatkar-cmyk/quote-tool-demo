# Carpentry quote workspace (demo)

A chat app that drafts carpentry estimates. AI writes a structured draft, a web reader collects supplier prices, regular JavaScript calculates the money and a second model reviews the result.

The business name, supplier list, prices and images here are placeholders.

**Live demo:** https://quote-tool-demo.vercel.app (password-protected; ask for access)

## Run it

Needs Node.js 24 and pnpm.

```bash
pnpm install
cp .env.example .env.local   # set AI_GATEWAY_API_KEY
pnpm start
```

Then open http://localhost:3000. Leave `APP_PASSWORD` blank to skip sign-in.

`pnpm install` also sets up an optional web reader if Python 3.10+ is installed (a few hundred MB). To skip it, run `STEALTH_FETCH=0 pnpm install`.

## Tests

```bash
pnpm test
```
