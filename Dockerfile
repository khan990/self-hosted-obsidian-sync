# Stage 1: install everything, compile the server and its core, and build the dashboard and the web editor.
FROM node:26-slim AS build
WORKDIR /app
# The pinned Yarn release is in the repository, so no global Yarn or Corepack is needed.
COPY package.json yarn.lock .yarnrc.yml ./
COPY .yarn/releases .yarn/releases
# Every workspace's manifest, so the install matches the lockfile exactly.
COPY packages/core/package.json packages/core/
COPY packages/server/package.json packages/server/
COPY packages/dashboard/package.json packages/dashboard/
COPY packages/ui/package.json packages/ui/
COPY packages/web/package.json packages/web/
COPY packages/plugin/package.json packages/plugin/
COPY packages/headless-client/package.json packages/headless-client/
COPY packages/e2e/package.json packages/e2e/
RUN node .yarn/releases/yarn-*.cjs install --immutable
COPY tsconfig.base.json ./
COPY packages/core packages/core
COPY packages/server packages/server
COPY packages/dashboard packages/dashboard
COPY packages/ui packages/ui
COPY packages/web packages/web
ENV NEXT_TELEMETRY_DISABLED=1
RUN node .yarn/releases/yarn-*.cjs build:server && node .yarn/releases/yarn-*.cjs build:dashboard \
  && node .yarn/releases/yarn-*.cjs build:web

# Stage 2: the runtime image, with only what the server needs to run.
FROM node:26-slim
WORKDIR /app
COPY package.json yarn.lock .yarnrc.yml ./
COPY .yarn/releases .yarn/releases
COPY packages/core/package.json packages/core/
COPY packages/server/package.json packages/server/
COPY packages/dashboard/package.json packages/dashboard/
COPY packages/ui/package.json packages/ui/
COPY packages/web/package.json packages/web/
COPY packages/plugin/package.json packages/plugin/
COPY packages/headless-client/package.json packages/headless-client/
COPY packages/e2e/package.json packages/e2e/
RUN node .yarn/releases/yarn-*.cjs workspaces focus @vaultsync/server --production \
  && node .yarn/releases/yarn-*.cjs cache clean
COPY --from=build /app/packages/core/dist packages/core/dist
COPY --from=build /app/packages/server/dist packages/server/dist
COPY --from=build /app/packages/dashboard/dist packages/dashboard/dist
COPY --from=build /app/packages/web/dist packages/web/dist
ENV VAULTSYNC_DATA=/data PORT=8787
# Owned by the user the server runs as; a new volume mounted here takes this ownership.
RUN mkdir /data && chown node:node /data
VOLUME /data
EXPOSE 8787
USER node
CMD ["node", "packages/server/dist/main.js"]
