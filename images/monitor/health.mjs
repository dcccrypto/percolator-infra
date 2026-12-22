// GET /health: 200 while the monitor's last pass is recent (passes.jsonl line < 3 intervals old) and that pass ran; 503 otherwise. The monitor's
// own findings (stale feed, conservation) are alerts, not container health: a monitor that reports a problem is a healthy monitor.
import http from "node:http"; import fs from "node:fs";
const port = Number(process.env.HEALTH_PORT ?? 8090), interval = Number(process.env.MONITOR_INTERVAL_S ?? 60);
function last() { try { const t = fs.readFileSync("/data/passes.jsonl", "utf8").trimEnd().split("\n").pop(); return JSON.parse(t); } catch { return null; } }
http.createServer((req, res) => {
  if (req.url !== "/health") { res.writeHead(404); res.end(); return; }
  const l = last(); const age = l ? Math.round((Date.now() - Date.parse(l.at)) / 1000) : null;
  const ok = age !== null && age < 3 * interval + 30 && !(l.result && l.result.unparsed !== undefined);
  res.writeHead(ok ? 200 : 503, { "content-type": "application/json" });
  res.end(JSON.stringify({ ok, role: "monitor", lastPassAgeSec: age, lastRc: l?.rc ?? null }));
}).listen(port, "0.0.0.0");
