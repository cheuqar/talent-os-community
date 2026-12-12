# Docker Hub official Node.js 24.24.0 bookworm-slim linux/amd64 manifest.
FROM node:24.24.0-bookworm-slim@sha256:987aaf3d2df4ec9686fff519d7a4f88b30843b1eed8576c14a045db49fcced96 AS base
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 TALENT_WORKSPACE=agency
WORKDIR /app

FROM base AS build
COPY package.json package-lock.json ./
RUN test "$(node -p process.arch)" = x64 && npm ci --omit=dev --ignore-scripts --no-audit --no-fund
COPY next.config.mjs ./
COPY app/ app/
COPY lib/ lib/
COPY public/ public/
# Only lockfile-verified packages and the supplied source are available here.
RUN --network=none node -e 'require("better-sqlite3")(":memory:").close()' && npm run build && rm -rf .next/cache

FROM base
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/.next ./.next
COPY package.json next.config.mjs LICENSE ./
COPY public/ public/
COPY lib/ lib/
COPY scripts/workspace.mjs scripts/
COPY deploy/aws/workspace.mjs deploy/aws/
ENV HOME=/tmp
USER 10001:10001
CMD ["node", "node_modules/next/dist/bin/next", "start", "--hostname", "127.0.0.1", "--port", "4387"]
