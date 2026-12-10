FROM node:22-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

# Serves public/ web UI (sidebar workspaces) and REST API; auth via X-Team.
FROM node:22-slim
ENV NODE_ENV=production \
    NODE_NO_WARNINGS=1 \
    DB_PATH=/app/data/knowledge.db \
    DOCS_DIR=sample_docs
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY package.json ./
COPY src ./src
COPY public ./public
COPY scripts ./scripts
COPY sample_docs ./sample_docs
# COPY data/demo-keys.json ./demo-keys.json
RUN mkdir -p /app/data /app/node_modules/@huggingface/transformers/.cache \
    && chown -R node:node /app/data /app/node_modules/@huggingface/transformers/.cache
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=120s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["sh", "-c", "[ -f \"$DB_PATH\" ] || node scripts/build-index.js; exec node src/api/server.js"]
