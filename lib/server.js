'use strict';

const http = require('http');
const config = require('./config');
const state = require('./state');
const { log } = require('./logger');
const { runtime } = require('./utils');

function status() {
  return {
    bot: config.botName,
    status: state.status,
    connected: state.connected,
    user: state.user,
    uptime: runtime((Date.now() - state.startedAt) / 1000),
  };
}

function startServer() {
  const server = http.createServer((req, res) => {
    const url = (req.url || '/').split('?')[0];
    if (url === '/health' || url === '/healthz') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ ok: true, ...status() }));
    }
    const s = status();
    const color = s.connected ? '#22c55e' : '#f59e0b';
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${config.botName}</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0b0f19;color:#e5e7eb;font-family:system-ui,sans-serif}
.c{text-align:center;padding:32px;border:1px solid #1f2937;border-radius:16px;background:#111827}
h1{margin:0 0 8px}.d{display:inline-block;width:10px;height:10px;border-radius:50%;background:${color};margin-right:8px}
p{margin:6px 0;color:#9ca3af}</style></head>
<body><div class="c"><h1>${config.botName}</h1>
<p><span class="d"></span>${s.status.replace('_', ' ')}</p><p>Uptime: ${s.uptime}</p></div></body></html>`);
  });

  server.on('error', (e) => log.error('Web server error:', e.message));
  server.listen(config.port, '0.0.0.0', () => log.ok(`Web server listening on port ${config.port}`));

  // optional self-ping so free hosts don't idle the app
  if (config.appUrl && typeof fetch === 'function') {
    setInterval(() => {
      fetch(`${config.appUrl}/health`).catch(() => {});
    }, 5 * 60 * 1000).unref();
    log.info(`Keep-alive ping enabled → ${config.appUrl}`);
  }
  return server;
}

module.exports = { startServer };
