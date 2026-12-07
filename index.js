'use strict';

/**
 *  ╔══════════════════════════════╗
 *  ║        POPKID  MD  BOT       ║
 *  ╚══════════════════════════════╝
 *  Works on: Panels • Render • Heroku • Railway • VPS • Docker
 */

const path = require('path');
const config = require('./lib/config');
const state = require('./lib/state');
const { log } = require('./lib/logger');
const { prepareSession } = require('./lib/session');
const { loadPlugins } = require('./lib/loader');
const { startServer } = require('./lib/server');
const { startBot } = require('./lib/bot');

process.on('unhandledRejection', (e) => log.error('Unhandled rejection:', e && e.message ? e.message : e));
process.on('uncaughtException', (e) => log.error('Uncaught exception:', e && e.stack ? e.stack : e));
for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    log.info(`${sig} received, shutting down`);
    process.exit(0);
  });
}

async function main() {
  console.log(`\n  ⚡ ${config.botName} — starting…\n`);

  // 1. web server first (hosts like Render/Heroku/Railway need an open port)
  startServer();

  // 2. session
  let hasSession = false;
  try {
    hasSession = prepareSession();
  } catch (e) {
    log.error(e.message);
  }

  // 3. plugins (auto-loaded)
  loadPlugins(path.join(__dirname, 'plugins'));

  if (!hasSession) {
    state.status = 'no_session';
    log.error('No valid SESSION_ID found. Get one from the POPKID MD pairing site and set it as the SESSION_ID variable.');
    return;
  }

  // 4. connect
  await startBot();
}

main().catch((e) => {
  log.error('Fatal startup error:', e && e.stack ? e.stack : e);
});
