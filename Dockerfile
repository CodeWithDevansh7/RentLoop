FROM node:26.13.0-bookworm-slim AS base

RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        openssl ca-certificates \
    && rm -rf /var/lib/apt/lists/*


FROM base AS frontend-build

WORKDIR /app/frontend

COPY frontend/package.json frontend/package-lock.json ./

RUN npm ci

COPY frontend/ ./

RUN npm run build


FROM base AS backend-build

WORKDIR /app/backend

COPY backend/package.json backend/package-lock.json ./

RUN npm ci

COPY backend/ ./

RUN DATABASE_URL=postgresql://unused:unused@localhost:5432/unused \
    npm run db:generate

RUN npm run build

RUN npm prune --omit=dev


FROM base AS runtime

ENV NODE_ENV=production

WORKDIR /app/backend

COPY --from=backend-build /app/backend/package.json ./
COPY --from=backend-build /app/backend/node_modules ./node_modules
COPY --from=backend-build /app/backend/dist ./dist
COPY --from=backend-build /app/backend/prisma ./prisma
COPY --from=backend-build /app/backend/prisma.config.ts ./

COPY --from=frontend-build /app/frontend/dist /app/frontend/dist

USER node

EXPOSE 5000

CMD ["node", "dist/server.js"]