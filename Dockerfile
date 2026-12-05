# Stage 1: compile the server (NestJS needs a TypeScript build) and bundle the dashboard.
FROM node:26-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json tsconfig.server.json tsconfig.dashboard.json esbuild.config.mjs ./
COPY src/core src/core
COPY src/server src/server
COPY src/dashboard src/dashboard
RUN npm run build:server && npm run build:dashboard

# Stage 2: the runtime image, with production dependencies only.
FROM node:26-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY --from=build /app/dist dist
ENV VAULTSYNC_DATA=/data PORT=8787
VOLUME /data
EXPOSE 8787
USER node
CMD ["node", "dist/server/main.js"]
