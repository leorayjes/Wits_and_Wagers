# Wits and Wagers container image (SPEC N-14; ARCHITECTURE AD-23).
#   docker build -t wits-and-wagers .
#   docker run -d -p 3000:3000 -v wits-data:/data -e PUBLIC_URL=http://<this-machine>:3000 wits-and-wagers
# See docs/HOSTING.md for home-server, EC2 and Cloudflare tunnel setups.

# ---- Build: full toolchain, produces the server bundle and the client ----
FROM node:22-bookworm-slim AS build
WORKDIR /app
# Manifests first, so dependency layers are cached when only source changes.
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY packages/server/package.json packages/server/
COPY packages/client/package.json packages/client/
# No install scripts: git hooks don't apply in an image, and the native build tools
# (esbuild, rolldown) load their platform packages without them.
RUN npm ci --ignore-scripts
COPY . .
RUN npm run build

# ---- Runtime: production dependencies and built files only ----
FROM node:22-bookworm-slim AS runtime
ENV NODE_ENV=production \
    PORT=3000 \
    HOST=0.0.0.0 \
    DATA_DIR=/data
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY packages/server/package.json packages/server/
COPY packages/client/package.json packages/client/
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force
COPY --from=build /app/packages/server/dist packages/server/dist
COPY --from=build /app/packages/client/dist packages/client/dist
COPY content content
# Imported and edited question sets live on this volume (SPEC C-4, C-13, N-14).
RUN mkdir -p /data && chown node:node /data
VOLUME ["/data"]
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/healthz').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"
CMD ["node", "packages/server/dist/index.js"]
