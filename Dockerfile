# syntax=docker/dockerfile:1

# ---- build: install everything, compile, then drop the dev packages ----
FROM node:24-alpine AS build
WORKDIR /app

# Lockfile first, so the install layer is reused until dependencies change.
COPY package.json package-lock.json ./
RUN npm ci

COPY . .
RUN npm run build && npm prune --omit=dev

# ---- runtime: compiled code and production packages only ----
FROM node:24-alpine
ENV NODE_ENV=production
WORKDIR /app

# package.json is needed at runtime: "type": "module" makes Node load dist/ as
# ESM, and it holds the `typeorm` script that runs migrations.
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist

# Uploaded files: STORAGE_LOCAL_ROOT defaults to ./storage, which is /app/storage
# here. The app creates it at startup and fails if it cannot, and /app belongs to
# root, so prepare it for the node user. Mount a persistent volume on it.
RUN mkdir -p /app/storage && chown node:node /app/storage

USER node
EXPOSE 3000

# Exec form, so Node receives SIGTERM directly when the container stops.
CMD ["node", "dist/main.js"]
