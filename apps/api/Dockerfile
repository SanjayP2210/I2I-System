# syntax=docker/dockerfile:1.7
# The API and the background worker: one image, two commands (docker/entrypoint.sh: api, worker, migrate, seed-staging).
# Builds on arm64 and amd64 from the repo root, for example:
#   docker buildx build --platform linux/arm64,linux/amd64 -f apps/api/Dockerfile -t erp-api .
ARG NODE_IMAGE=node:22-bookworm-slim

# ---- build: all dependencies, compile shared and the API
FROM ${NODE_IMAGE} AS build
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit --no-fund
COPY packages/shared packages/shared
COPY apps/api apps/api
RUN npm run build -w packages/shared && npm run build -w apps/api

# ---- runtime: production dependencies only, the build output, the fonts beside dist, non-root
FROM ${NODE_IMAGE} AS runtime
ENV NODE_ENV=production
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends openssl tini && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
RUN --mount=type=cache,target=/root/.npm npm ci --omit=dev --no-audit --no-fund -w apps/api -w packages/shared \
  && rm -rf /root/.cache
COPY --from=build /app/packages/shared/dist packages/shared/dist
COPY --from=build /app/apps/api/dist apps/api/dist
COPY apps/api/prisma/schema.prisma apps/api/prisma/schema.prisma
COPY apps/api/prisma/migrations apps/api/prisma/migrations
# PDF fonts: dist/print/pdf-text.js reads ../../assets/fonts. The API and the worker check they are here at start.
COPY apps/api/assets apps/api/assets
# The Prisma client for this image's platform (arm64 or amd64), generated here and not copied from the build stage.
RUN npx prisma generate --schema apps/api/prisma/schema.prisma \
  && test -f apps/api/assets/fonts/NotoSans-Regular.ttf || (echo "PDF fonts missing in apps/api/assets/fonts" >&2; exit 1)
COPY --chmod=755 apps/api/docker/entrypoint.sh /usr/local/bin/erp-entrypoint
USER node
WORKDIR /app/apps/api
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/v1/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" || exit 1
ENTRYPOINT ["/usr/bin/tini", "--", "erp-entrypoint"]
CMD ["api"]
