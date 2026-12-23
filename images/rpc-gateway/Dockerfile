# rpc-gateway: one RPC request budget per task (no dependencies). gateway.mjs is the file the devnet Mac runs, byte for byte
# (sha256 8b27ee6a7c6dc515e6f5e7795d2294b9e4b8951726c8a9fda6e6f5ae66ebf8e7, 23 Dec 2026). It listens on 127.0.0.1 only.
FROM node:25.6.1-slim@sha256:34d76bac75fba8eea764d3b79b05be7a77fa0651d7b956b011b4a55837fdbc02
RUN useradd --system --uid 10001 --shell /usr/sbin/nologin lean
WORKDIR /app
COPY gateway.mjs ./
USER lean
CMD ["node", "/app/gateway.mjs"]
