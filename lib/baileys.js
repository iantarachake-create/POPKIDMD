'use strict';

// Loads Baileys whether it is shipped as CommonJS or ESM
let cached;
async function loadBaileys() {
  if (cached) return cached;
  try {
    cached = require('@whiskeysockets/baileys');
  } catch (e) {
    if (e && (e.code === 'ERR_REQUIRE_ESM' || /ES Module/i.test(e.message))) {
      cached = await import('@whiskeysockets/baileys');
    } else {
      throw e;
    }
  }
  return cached;
}

module.exports = { loadBaileys };
