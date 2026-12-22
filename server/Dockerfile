# Servidor do modo online do Ludo Faísca (usado pelo Render quando o serviço é do tipo Docker)
FROM node:20-alpine
WORKDIR /app
COPY server/package.json server/package-lock.json server/
RUN cd server && npm ci --omit=dev
COPY index.html ./
COPY server/ server/
ENV NODE_ENV=production
EXPOSE 10000
CMD ["node", "server/server.js"]
