FROM node:26-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY src/core src/core
COPY src/server src/server
ENV VAULTSYNC_DATA=/data PORT=8787
VOLUME /data
EXPOSE 8787
USER node
CMD ["node", "src/server/main.ts"]
