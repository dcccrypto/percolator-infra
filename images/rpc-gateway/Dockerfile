# rpc-gateway v2: one RPC request budget per task (no dependencies; websocket plane for getSlot/getBlockTime and signature status, flagged account cache, gPA superset).
# gpa-complete.mjs is the file the devnet Mac runs, byte for byte (25 Dec 2026, ~/leanmig/svc/rpc-gateway). gateway.mjs is newer: the Mac runs 8e38783c until it is switched. CI checks these two lines:
# sha256 ba4f042157dc912e345f5ce67405f6fa4e2267a277732e79b3420d7a00d36730 gateway.mjs
# sha256 2858372d62ac3faa042373ce4e87c6017f0797f6cafad79e486558b349f28bd0 gpa-complete.mjs
# features.json is the Mac's too; GW_FEATURES_FILE points at another one. It listens on 127.0.0.1 only (the sidecar of a task: same network namespace).
# Read-only root filesystem: it writes nothing but (optionally) GW_STATS_FILE. Linux amd64 + arm64 (the arm64 image carries the tag suffix -arm64, see .github/workflows/images.yml).
# Build context: images/rpc-gateway + images/obs/obs.mjs (assembled by the workflow).
FROM node:25.6.1-slim@sha256:34d76bac75fba8eea764d3b79b05be7a77fa0651d7b956b011b4a55837fdbc02
RUN useradd --system --uid 10001 --shell /usr/sbin/nologin lean
LABEL org.opencontainers.image.source="https://github.com/dcccrypto/percolator-infra" org.opencontainers.image.description="Percolator devnet rpc-gateway v2"
WORKDIR /app
COPY gateway.mjs gpa-complete.mjs features.json obs.mjs run.sh ./
ARG GIT_SHA=unknown
ENV NODE_ENV=production OBS_RELEASE_SHA=$GIT_SHA
USER lean
ENTRYPOINT ["/bin/sh", "/app/run.sh"]
