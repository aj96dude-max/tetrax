FROM node:22-alpine AS base
RUN corepack enable && corepack prepare pnpm@12.26.0 --activate
WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json turbo.json ./
COPY packages/engine/package.json ./packages/engine/
COPY apps/server/package.json ./apps/server/
COPY apps/server/prisma ./apps/server/prisma

RUN pnpm install --frozen-lockfile

COPY packages/engine ./packages/engine
COPY apps/server ./apps/server

RUN pnpm --filter @tetrax/engine build \
  && pnpm --filter @tetrax/server db:generate \
  && pnpm --filter @tetrax/server build

ENV NODE_ENV=production
ENV PORT=4000
EXPOSE 4000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 4000) + '/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["sh", "-c", "pnpm --filter @tetrax/server db:migrate && node apps/server/dist/index.js"]
