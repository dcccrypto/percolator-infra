# Lean monitor (percolator-lean ops/monitor, #34): pure Node builtins, no dependencies. Built by .github/workflows/images.yml from percolator-lean at
# LEAN_SHA (the build context is that checkout's ops/ dir + this directory). Same image devnet and mainnet.
# Read-only root filesystem: it writes only /data (state, passes) and /tmp. Sentry: obs.mjs (DSN file, see run.sh).
FROM node:25.6.1-slim@sha256:34d76bac75fba8eea764d3b79b05be7a77fa0651d7b956b011b4a55837fdbc02
RUN apt-get update && apt-get install -y --no-install-recommends tini && rm -rf /var/lib/apt/lists/* \
 && useradd --system --uid 10001 --create-home --shell /usr/sbin/nologin lean && mkdir -p /data && chown lean:lean /data
WORKDIR /app
COPY ops/ ops/
COPY run.sh health.mjs obs.mjs ./
LABEL org.opencontainers.image.source="https://github.com/dcccrypto/percolator-infra" org.opencontainers.image.description="Percolator Lean monitor"
ARG GIT_SHA=unknown
USER lean
ENV OBS_RELEASE_SHA=$GIT_SHA MONITOR_CLUSTER=devnet MONITOR_INTERVAL_S=60 MONITOR_DEEP_EVERY=5 HEALTH_PORT=8090 MONITOR_MANIFEST=/config/stack-manifest.public.json
VOLUME ["/data"]
EXPOSE 8090
HEALTHCHECK --interval=30s --timeout=5s --start-period=120s CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.HEALTH_PORT||8090)+'/health').then(r=>process.exit(r.status===200?0:1)).catch(()=>process.exit(1))"]
ENTRYPOINT ["/usr/bin/tini", "--", "/bin/sh", "/app/run.sh"]
