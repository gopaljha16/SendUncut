FROM node:24-bookworm-slim AS build
WORKDIR /src
ENV NEXT_TELEMETRY_DISABLED=1
RUN corepack enable

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/web/package.json ./apps/web/package.json
COPY apps/signaling/package.json ./apps/signaling/package.json
COPY packages/protocol/package.json ./packages/protocol/package.json
COPY packages/transfer-engine/package.json ./packages/transfer-engine/package.json
RUN pnpm install --frozen-lockfile

COPY apps ./apps
COPY packages ./packages
ARG NEXT_PUBLIC_SITE_URL
ARG NEXT_PUBLIC_SIGNAL_URL
RUN pnpm build && pnpm --filter @senduncut/signaling deploy --prod --legacy /runtime

FROM node:24-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8787 STATIC_DIR=/app/web
COPY --from=build --chown=node:node /runtime/ ./signal/
COPY --from=build --chown=node:node /src/apps/web/out/ ./web/
# Mount a volume here and point RELAY_USAGE_FILE into it when the optional relay is enabled.
RUN mkdir /data && chown node:node /data
USER node
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+process.env.PORT+'/readyz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "signal/src/server.mjs"]
