# GameFinder en conteneur : la base SQLite et le secret de chiffrement vivent dans le volume /data.
FROM node:22-slim

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3200 \
    DATA_DIR=/data \
    SECRET_FILE=/data/.secret \
    TRUST_PROXY=uniquelocal

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY . .
RUN mkdir -p /data && chown node:node /data

USER node
VOLUME /data
EXPOSE 3200

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3200) + '/api/about').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"

CMD ["node", "--disable-warning=ExperimentalWarning", "src/server.js"]
