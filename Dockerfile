# Build stage (runs natively on the builder host CPU for fast TypeScript compilation)
FROM --platform=$BUILDPLATFORM node:20-alpine AS builder
WORKDIR /app

# Install pnpm
RUN corepack enable && corepack prepare pnpm@9.0.0 --activate

# Copy package files
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
# The desktop package is not built here, but pnpm needs its manifest for
# --frozen-lockfile to match the lockfile's workspace projects.
COPY apps/desktop/package.json apps/desktop/

# Copy Prisma schema (needed for postinstall generate)
COPY apps/api/prisma ./apps/api/prisma/
COPY apps/api/prisma.config.ts ./apps/api/

# Install all dependencies (ignoring scripts to prevent prisma generate failure)
# Only the api and web projects are needed for the add-on image; skipping the
# desktop project keeps Electron's toolchain out of this build.
RUN pnpm install --frozen-lockfile --ignore-scripts \
    --filter ./apps/api --filter ./apps/web


# Copy source code
COPY . .

# Generate Prisma client and build API
WORKDIR /app/apps/api
RUN npx prisma generate
RUN echo "=== Prisma client generated ===" && ls -la src/generated/client/ || echo "Generated folder missing!"
RUN npx nest build
RUN echo "=== API build complete ===" && ls -la dist/ && ls -la dist/src/ || echo "Build output missing!"

# Build web
WORKDIR /app/apps/web
RUN npm run build
RUN echo "=== Web build complete ===" && ls -la dist/ || echo "Web build missing!"

# The connection helper behind "Use on your phone". Go cross-compiles it, so this
# also runs on the builder's own CPU.
FROM --platform=$BUILDPLATFORM golang:1.27-alpine AS phone-link
ARG TARGETARCH
WORKDIR /src
COPY apps/phone-link/go.mod apps/phone-link/go.sum ./
RUN go mod download
COPY apps/phone-link/*.go ./
RUN CGO_ENABLED=0 GOARCH="${TARGETARCH:-$(go env GOARCH)}" \
    go build -trimpath -ldflags="-s -w" -o /priperfin-phone .

# Production stage
FROM node:20-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production

# Install runtime dependencies (libstdc++ is needed by compiled C++ native modules)
RUN apk add --no-cache bash curl jq libstdc++

# Install bashio for Home Assistant
RUN curl -J -L -o /tmp/bashio.tar.gz \
    "https://github.com/hassio-addons/bashio/archive/v0.16.2.tar.gz" \
    && mkdir /tmp/bashio \
    && tar zxvf /tmp/bashio.tar.gz --strip 1 -C /tmp/bashio \
    && mv /tmp/bashio/lib /usr/lib/bashio \
    && ln -s /usr/lib/bashio/bashio /usr/bin/bashio \
    && rm -rf /tmp/bashio /tmp/bashio.tar.gz

# Copy package.json for production install
COPY apps/api/package.json ./

# Install production dependencies:
# 1. Install build tools in a virtual package (.build-deps)
# 2. Delete postinstall script to skip prisma generate (CLI not in prod)
# 3. Compile native modules (better-sqlite3, bcrypt)
# 4. Clean npm cache, node-gyp caches, and intermediate .o files
# 5. Remove .build-deps all in the SAME layer to keep the image lean
RUN apk add --no-cache --virtual .build-deps python3 make g++ \
    && npm pkg delete scripts.postinstall \
    && npm install --omit=dev --legacy-peer-deps --no-audit --no-fund \
    && npm cache clean --force \
    && rm -rf /root/.npm /root/.node-gyp /tmp/* \
    && find node_modules -type d -name "obj.target" -prune -exec rm -rf {} + \
    && find node_modules -type f -name "*.o" -delete \
    && apk del .build-deps

# Copy built API (note: output is in dist/src/ due to tsconfig)
COPY --from=builder /app/apps/api/dist ./dist

# Copy Prisma files
COPY --from=builder /app/apps/api/prisma ./prisma
COPY --from=builder /app/apps/api/prisma.config.ts ./

# Copy generated Prisma client (nest-cli.json now copies it to dist/src/generated during build)
# This is a backup in case the asset copy didn't work
COPY --from=builder /app/apps/api/dist/src/generated ./dist/src/generated

# Copy frontend build
COPY --from=builder /app/apps/web/dist ./client

# Copy the phone connection helper, and say where it keeps its identity
COPY --from=phone-link /priperfin-phone ./bin/priperfin-phone
ENV PRIPERFIN_PHONE_LINK_PATH=/app/bin/priperfin-phone \
    PRIPERFIN_PHONE_LINK_DIR=/data/phone-access

# Copy startup script
COPY run.sh /run.sh
RUN sed -i -e 's/\r$//' /run.sh \
    && chmod 755 /run.sh \
    && cp /run.sh /usr/local/bin/docker-entrypoint.sh \
    && chmod 755 /usr/local/bin/docker-entrypoint.sh

# Create data directory
RUN mkdir -p /data

# Health check
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD curl -f http://localhost:3000/health || exit 1

ENTRYPOINT ["/run.sh"]
