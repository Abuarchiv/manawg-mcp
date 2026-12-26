# syntax=docker/dockerfile:1

FROM node:24-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f AS build
WORKDIR /app
# Corepack is pinned so the pnpm download does not depend on the version bundled in the base image.
RUN npm install -g corepack@0.36.0 --no-audit --no-fund && corepack enable
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile
COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN pnpm build && pnpm prune --prod

FROM node:24-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f AS runtime
# The MCP Registry checks this label against the name in server.json.
LABEL io.modelcontextprotocol.server.name="com.manawg/mcp"
WORKDIR /app
ENV NODE_ENV=production \
    MANAWG_TRANSPORT=http \
    MANAWG_HTTP_HOST=0.0.0.0 \
    MANAWG_HTTP_PORT=8080 \
    MANAWG_SESSION_CACHE=/data/session.json

# npm, npx, corepack and yarn are not used at run time and bring their own dependencies.
# CVE-2026-124747: the pinned Node base still ships busybox 1.38.0-r9, the fix is in r12;
# drop the apk line once the base contains the fix.
RUN rm -rf /usr/local/lib/node_modules /opt/yarn-* \
      /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /usr/local/bin/yarn /usr/local/bin/yarnpkg \
    && apk upgrade --no-cache busybox busybox-binsh ssl_client \
    && addgroup -S manawg && adduser -S -G manawg manawg \
    && mkdir -p /data \
    && chown manawg:manawg /data

# The application stays owned by root, so the server can write only /data.
COPY --from=build /app/package.json ./package.json
COPY --from=build /app/dist ./dist
COPY public ./public
COPY --from=build /app/node_modules ./node_modules
USER manawg

EXPOSE 8080
VOLUME ["/data"]
# Only the HTTP transport has an endpoint to probe; a stdio container counts as healthy.
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD [ "$MANAWG_TRANSPORT" != "http" ] || wget -q -O /dev/null "http://127.0.0.1:${MANAWG_HTTP_PORT:-8080}/health" || exit 1
CMD ["node", "dist/index.js"]
