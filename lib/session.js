'use strict';

const fs = require('fs');
const path = require('path');
const config = require('./config');
const { log } = require('./logger');

/**
 * Session ID format (from the POPKID MD pairing site):
 *   POPKID-MD;;;<base64 of creds.json>
 */
function parseSessionId(raw) {
  let s = String(raw || '').trim().replace(/^["']+|["']+$/g, '');
  if (!s) return null;

  const idx = s.indexOf(';;;');
  if (idx !== -1) {
    const prefix = s.slice(0, idx).trim().toUpperCase();
    if (prefix !== config.sessionPrefix) {
      throw new Error(`Invalid session prefix "${s.slice(0, idx)}" (expected ${config.sessionPrefix};;;)`);
    }
    s = s.slice(idx + 3);
  }
  s = s.replace(/\s+/g, '');

  let json;
  try {
    json = Buffer.from(s, 'base64').toString('utf8');
  } catch (_) {
    throw new Error('SESSION_ID is not valid base64');
  }

  let creds;
  try {
    creds = JSON.parse(json);
  } catch (_) {
    throw new Error('SESSION_ID could not be decoded (corrupted or incomplete). Generate a new one.');
  }
  if (!creds || typeof creds !== 'object' || !creds.noiseKey || !creds.signedIdentityKey) {
    throw new Error('SESSION_ID does not contain valid WhatsApp credentials');
  }
  return { json, creds };
}

const readJson = (file) => {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (_) { return null; }
};

function clearDir(dir) {
  if (!fs.existsSync(dir)) return;
  for (const f of fs.readdirSync(dir)) fs.rmSync(path.join(dir, f), { recursive: true, force: true });
}

/**
 * Writes the decoded creds to <sessionDir>/creds.json.
 * If the same account is already stored on disk (e.g. VPS / panel with persistent storage),
 * the stored copy is kept because Baileys keeps it updated.
 * Returns true when a usable session exists.
 */
function prepareSession() {
  const dir = path.resolve(config.sessionDir);
  const file = path.join(dir, 'creds.json');
  fs.mkdirSync(dir, { recursive: true });

  const parsed = config.sessionId ? parseSessionId(config.sessionId) : null;

  if (!parsed) {
    if (readJson(file)) {
      log.info('No SESSION_ID set — using existing session from disk');
      return true;
    }
    return false;
  }

  const existing = readJson(file);
  const same =
    existing &&
    ((existing.advSecretKey && existing.advSecretKey === parsed.creds.advSecretKey) ||
      (existing.me && parsed.creds.me && existing.me.id === parsed.creds.me.id));

  if (same) {
    log.info('Session already on disk — keeping the stored copy');
    return true;
  }

  clearDir(dir);
  fs.writeFileSync(file, parsed.json);
  log.ok(`Session ID decoded${parsed.creds.me ? ` (${String(parsed.creds.me.id).split(':')[0].split('@')[0]})` : ''}`);
  return true;
}

function clearSession() {
  clearDir(path.resolve(config.sessionDir));
}

module.exports = { parseSessionId, prepareSession, clearSession };
