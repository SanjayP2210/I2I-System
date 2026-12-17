# syntax=docker/dockerfile:1.7
# The web app: a static Vite build served by nginx as a non-root user on port 8080. Builds on arm64 and amd64:
#   docker buildx build --platform linux/arm64,linux/amd64 -f apps/web/Dockerfile --build-arg VITE_APP_ENV=staging -t erp-web .
# VITE_APP_ENV=staging shows the STAGING strip on every page; leave it empty for production.
ARG NODE_IMAGE=node:22-bookworm-slim

FROM ${NODE_IMAGE} AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit --no-fund
COPY packages/shared packages/shared
COPY apps/web apps/web
ARG VITE_APP_ENV=
ENV VITE_APP_ENV=${VITE_APP_ENV}
RUN npm run build -w apps/web

FROM nginxinc/nginx-unprivileged:1.27-alpine AS runtime
COPY apps/web/docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/apps/web/dist /usr/share/nginx/html
USER 101
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --retries=3 CMD wget -q -O /dev/null http://127.0.0.1:8080/healthz || exit 1
