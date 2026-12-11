# syntax=docker/dockerfile:1

FROM node:24-alpine@sha256:0b019592717d952c939500c73f855a8441f7b6d0b9ad4b4cdcaf086c7de477c4 AS build
WORKDIR /app
# Corepack is pinned so the pnpm download does not depend on the version bundled in the base image.
RUN npm install -g corepack@0.36.0 --no-audit --no-fund && corepack enable
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile
COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN pnpm build && pnpm prune --prod

FROM node:24-alpine@sha256:0b019592717d952c939500c73f855a8441f7b6d0b9ad4b4cdcaf086c7de477c4 AS runtime
WORKDIR /app
ENV NODE_ENV=production \
    MANAWG_TRANSPORT=http \
    MANAWG_HTTP_HOST=0.0.0.0 \
    MANAWG_HTTP_PORT=8080 \
    MANAWG_SESSION_CACHE=/data/session.json

COPY --from=build /app/package.json ./package.json
COPY --from=build /app/dist ./dist
COPY --from=build /app/node_modules ./node_modules

RUN addgroup -S manawg && adduser -S -G manawg manawg \
    && mkdir -p /data \
    && chown -R manawg:manawg /data /app
USER manawg

EXPOSE 8080
VOLUME ["/data"]
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -q -O /dev/null "http://127.0.0.1:${MANAWG_HTTP_PORT:-8080}/health" || exit 1
CMD ["node", "dist/index.js"]
