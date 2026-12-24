# Stage 1: Build monorepo (shared, server, web)
FROM node:24-bookworm-slim AS builder
WORKDIR /app

COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY packages/server/package.json packages/server/
COPY packages/web/package.json packages/web/

RUN npm ci

COPY packages ./packages
RUN npm run build

# Stage 2: Production runtime (with optional Calibre for MOBI/AZW3/RTF/ODT)
FROM node:24-bookworm-slim AS runtime
WORKDIR /app

ARG INSTALL_CALIBRE=false
RUN if [ "$INSTALL_CALIBRE" = "true" ]; then \
      apt-get update && apt-get install -y --no-install-recommends calibre && \
      rm -rf /var/lib/apt/lists/*; \
    fi

ENV NODE_ENV=production
ENV PORT=3000
ENV DATA_DIR=/data

COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY packages/server/package.json packages/server/
COPY packages/web/package.json packages/web/
RUN npm ci --omit=dev

COPY --from=builder /app/packages/shared/dist ./packages/shared/dist
COPY --from=builder /app/packages/server/dist ./packages/server/dist
COPY --from=builder /app/packages/web/dist ./packages/web/dist

VOLUME ["/data"]
EXPOSE 3000

CMD ["node", "packages/server/dist/index.js"]
