# Stage 1: Build React + Vite frontend
FROM node:22-alpine AS frontend-builder
WORKDIR /app/frontend
COPY frontend/package.json frontend/package-lock.json* ./
RUN npm ci || npm install
COPY frontend/ ./
RUN npm run build

# Stage 2: Build Fastify + TypeScript backend
FROM node:22-alpine AS backend-builder
WORKDIR /app/backend
COPY backend/package.json backend/package-lock.json* ./
RUN npm ci || npm install
COPY backend/ ./
RUN npm run build && npm prune --omit=dev

# Stage 3: Minimal production runtime
FROM node:22-alpine AS runtime
LABEL org.opencontainers.image.source="https://github.com/UptightGlitter/cloudbridge"
LABEL org.opencontainers.image.description="CloudBridge - Interface web moderna multi-nuvem para rclone (inclui Drime)"
LABEL org.opencontainers.image.licenses="MIT"

RUN apk add --no-cache tzdata wget

WORKDIR /app

# Create persistent data directory owned by non-root node user
RUN mkdir -p /data && chown -R node:node /app /data

COPY --from=backend-builder --chown=node:node /app/backend/package.json ./package.json
COPY --from=backend-builder --chown=node:node /app/backend/node_modules ./node_modules
COPY --from=backend-builder --chown=node:node /app/backend/dist ./dist
COPY --from=frontend-builder --chown=node:node /app/frontend/dist ./public

ENV NODE_ENV=production
ENV PORT=8080
ENV HOST=0.0.0.0
ENV DATA_DIR=/data
ENV STATIC_DIR=/app/public

USER node
EXPOSE 8080

HEALTHCHECK --interval=20s --timeout=5s --start-period=15s --retries=3 \
  CMD wget -qO- http://127.0.0.1:${PORT}/api/system/health >/dev/null 2>&1 || exit 1

CMD ["node", "--no-warnings=ExperimentalWarning", "dist/index.js"]
