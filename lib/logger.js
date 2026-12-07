'use strict';

const pino = require('pino');

// Baileys' own logger stays silent unless LOG_LEVEL is set
const baileysLogger = pino({ level: process.env.LOG_LEVEL || 'silent' });

const stamp = () => new Date().toISOString().replace('T', ' ').slice(0, 19);
const log = {
  info: (...a) => console.log(`[${stamp()}] ℹ️ `, ...a),
  ok: (...a) => console.log(`[${stamp()}] ✅`, ...a),
  warn: (...a) => console.warn(`[${stamp()}] ⚠️ `, ...a),
  error: (...a) => console.error(`[${stamp()}] ❌`, ...a),
};

module.exports = { log, baileysLogger };
