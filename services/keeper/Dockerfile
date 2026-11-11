# Build from the repo root:  docker build -f services/keeper/Dockerfile .
FROM node:22-slim
RUN corepack enable
WORKDIR /app
COPY . .
RUN pnpm install --frozen-lockfile --filter "@backstop/keeper..." \
 && pnpm --filter "@backstop/keeper..." build
ENV NODE_ENV=production
# Railway sets PORT; the keeper serves GET /health on it.
CMD ["node", "services/keeper/dist/cli.js", "run"]
