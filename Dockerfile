# Debian Bookworm（node:24-slim）。standalone + 生产 node_modules（mcpservers 子进程用）。
# 以 node 用户跑；可写目录 data/runtime。

# ---- builder ----
FROM node:24-slim AS builder
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY src ./src
COPY mcpservers ./mcpservers
COPY data/seeds ./data/seeds
COPY next.config.ts tsconfig.json postcss.config.js ./
RUN pnpm build && pnpm prune --prod

# ---- sandbox：调度器与执行容器共用，不包含应用、关卡答案或种子数据 ----
FROM node:24-slim AS sandbox
WORKDIR /app
COPY src/sandbox/broker.ts src/sandbox/docker.ts src/sandbox/protocol.ts src/sandbox/worker.ts src/sandbox/queue.ts ./src/sandbox/
USER node
CMD ["node", "src/sandbox/broker.ts"]

# ---- runner ----
FROM node:24-slim AS runner
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    HOSTNAME=0.0.0.0 \
    PORT=8600
COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/.next/static ./.next/static
COPY --from=builder /app/mcpservers ./mcpservers
COPY --from=builder /app/src ./src
COPY --from=builder /app/data/seeds ./data/seeds
RUN mkdir -p data/runtime && chown -R node:node data/runtime
USER node
EXPOSE 8600
CMD ["node", "server.js"]
