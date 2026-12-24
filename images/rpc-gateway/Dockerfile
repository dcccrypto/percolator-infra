# rpc-gateway v2: one RPC request budget per task (no dependencies; websocket plane for getSlot/getBlockTime and signature status, flagged account cache, gPA superset).
# gateway.mjs is the file the devnet Mac runs, byte for byte (sha256 cff2240455b8f20a404471deaa209b5602db51ee5beee80cb94452b104dab8b9, 24 Dec 2026, ~/leanmig/svc/rpc-gateway). features.json is the Mac's too
# ({"wsAccounts":true}); GW_FEATURES_FILE points at another one. It listens on 127.0.0.1 only (the sidecar of a task: same network namespace).
# Read-only root filesystem: it writes nothing but (optionally) GW_STATS_FILE. Linux amd64 + arm64 (the arm64 image carries the tag suffix -arm64, see .github/workflows/images.yml).
# Build context: images/rpc-gateway + images/obs/obs.mjs (assembled by the workflow).
FROM node:25.6.1-slim@sha256:34d76bac75fba8eea764d3b79b05be7a77fa0651d7b956b011b4a55837fdbc02
RUN useradd --system --uid 10001 --shell /usr/sbin/nologin lean
LABEL org.opencontainers.image.source="https://github.com/dcccrypto/percolator-infra" org.opencontainers.image.description="Percolator devnet rpc-gateway v2"
WORKDIR /app
COPY gateway.mjs features.json obs.mjs run.sh ./
ARG GIT_SHA=unknown
ENV NODE_ENV=production OBS_RELEASE_SHA=$GIT_SHA
USER lean
ENTRYPOINT ["/bin/sh", "/app/run.sh"]
