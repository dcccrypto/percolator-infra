# The devnet stack in AWS, in ONE image, run by supervisor.mjs (each process restarts alone). arm64. Built by .github/workflows/images.yml
# from the keeper and indexer repos at pinned SHAs. The task definition's switches say what starts:
#   rpc-gateway, a keeper (the launch keeper, or the saver and outsider of keeper#612), indexer, its database copy (Litestream), Cloudflare tunnel
# No key, token or url is in the image. Writable paths: /data, /run/sup, /tmp (volumes); everything else is read-only in the task.
# Build context (assembled by the workflow): keeper/ saver/ indexer/ gateway/ sup/ obs.mjs
FROM node:25.6.1-slim@sha256:34d76bac75fba8eea764d3b79b05be7a77fa0651d7b956b011b4a55837fdbc02 AS deps
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates git python3 make g++ && npm install -g pnpm@10.33.0
WORKDIR /app/keeper
COPY keeper/package.json keeper/pnpm-lock.yaml ./
COPY keeper/vendor ./vendor
RUN pnpm install --frozen-lockfile --prod
WORKDIR /app/indexer
COPY indexer/package.json indexer/pnpm-lock.yaml indexer/pnpm-workspace.yaml ./
COPY indexer/vendor ./vendor
# all dependencies: the service runs through tsx, as on the Mac
RUN pnpm install --frozen-lockfile

FROM litestream/litestream:0.5.21@sha256:6b1f965e3f8d6bc6b8b6664f956526b340e10b5f7ae04dc2b51c9cbce097d1a1 AS litestream
FROM cloudflare/cloudflared:2026.12.2@sha256:1984c699f48667554b8249e4f4953bf3d217ec20a9f6974a3770fb79712087e4 AS cloudflared

FROM node:25.6.1-slim@sha256:34d76bac75fba8eea764d3b79b05be7a77fa0651d7b956b011b4a55837fdbc02
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates tini && rm -rf /var/lib/apt/lists/* \
 && find / -xdev -type f -perm /6000 -exec chmod a-s {} +
COPY --from=deps /app/keeper /app/keeper
COPY --from=deps /app/indexer /app/indexer
COPY keeper/tsconfig.json /app/keeper/
COPY keeper/src /app/keeper/src
# the saver (keeper#612) is the same repo at another commit: same lockfile (the workflow refuses to build otherwise), so it uses the launch keeper's
# installed packages
COPY saver/package.json saver/tsconfig.json /app/saver/
COPY saver/src /app/saver/src
RUN ln -s /app/keeper/node_modules /app/saver/node_modules
COPY indexer/tsconfig.json /app/indexer/
COPY indexer/src /app/indexer/src
COPY --from=litestream /usr/local/bin/litestream /usr/local/bin/litestream
COPY --from=cloudflared /usr/local/bin/cloudflared /usr/local/bin/cloudflared
COPY gateway/ /app/gateway/
COPY sup/ /app/sup/
COPY obs.mjs /app/obs.mjs
ARG GIT_SHA=unknown
ARG KEEPER_SHA=unknown
ARG INDEXER_SHA=unknown
ARG SAVER_SHA=unknown
LABEL org.opencontainers.image.source="https://github.com/dcccrypto/percolator-infra" org.opencontainers.image.description="Percolator devnet stack in one container" \
      perc.keeper.sha=$KEEPER_SHA perc.indexer.sha=$INDEXER_SHA perc.saver.sha=$SAVER_SHA
ENV NODE_ENV=production OBS_RELEASE_SHA=$GIT_SHA
# root, so that the supervisor can give every process its own user and secret files; the task drops the capabilities it does not need
ENTRYPOINT ["/usr/bin/tini", "--", "node", "/app/sup/main.mjs"]
