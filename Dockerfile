FROM node:24-bookworm-slim

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=10000 \
    DEMOSHOP_BACKGROUND=0 \
    STEALTH_PYTHON=/app/.venv/bin/python \
    PLAYWRIGHT_BROWSERS_PATH=/opt/browsers
WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends python3 python3-venv ca-certificates \
    && rm -rf /var/lib/apt/lists/* \
    && corepack enable && corepack prepare pnpm@10.30.3 --activate

COPY requirements-stealth.txt ./
RUN python3 -m venv .venv \
    && .venv/bin/pip install --no-cache-dir -r requirements-stealth.txt \
    && .venv/bin/scrapling install \
    && chmod -R a+rX /opt/browsers \
    && rm -rf /var/lib/apt/lists/*

COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile --prod=false --ignore-scripts
COPY . .
RUN pnpm build && mkdir -p .data && chown -R node:node .data

USER node
EXPOSE 10000
CMD ["node", "src/server.mjs"]
