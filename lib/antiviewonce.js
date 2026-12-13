'use strict';

// Anti-view-once: when enabled, every view-once image / video / voice note is downloaded the
// moment it arrives (WhatsApp removes the keys from the quoted copy, so it can't be fetched
// later). `.vv` then looks the saved copy up by message id.
// Copies are kept in memory only (never written to disk) and are lost on restart.
// Settings persist in data/antiviewonce.json.

const fs = require('fs');
const path = require('path');
const config = require('./config');
const { log, baileysLogger } = require('./logger');
const baileys = require('./baileys');
const { unwrap, getType } = require('./serialize');

const SAVE_FILE = path.join(__dirname, '..', 'data', 'antiviewonce.json');
const MAX_ITEMS = 50;
const MAX_BYTES = 150 * 1024 * 1024;   // total memory used by saved copies
const MAX_FILE = 50 * 1024 * 1024;     // skip single files bigger than this
const store = new Map();               // message id -> { buffer, kind, mimetype, ptt, caption, at }
let totalBytes = 0;

/* ---------------- settings ---------------- */

function loadSaved() {
  try {
    const saved = JSON.parse(fs.readFileSync(SAVE_FILE, 'utf8'));
    if (typeof saved.enabled === 'boolean') config.antiViewOnce = saved.enabled;
  } catch (_) { /* no saved settings yet */ }
}

function saveSettings() {
  try {
    fs.mkdirSync(path.dirname(SAVE_FILE), { recursive: true });
    fs.writeFileSync(SAVE_FILE, JSON.stringify({ enabled: !!config.antiViewOnce }));
  } catch (e) {
    log.warn('Could not save antiviewonce settings:', e.message);
  }
}

if (config.antiViewOnce === undefined) config.antiViewOnce = String(process.env.ANTIVIEWONCE || '').toLowerCase() === 'true';
loadSaved();

function clear() { store.clear(); totalBytes = 0; }
function setEnabled(on) { config.antiViewOnce = !!on; if (!on) clear(); saveSettings(); }

/* ---------------- helpers ---------------- */

const VO_KEYS = ['viewOnceMessageV2Extension', 'viewOnceMessageV2', 'viewOnceMessage'];
const KINDS = { imageMessage: 'image', videoMessage: 'video', audioMessage: 'audio' };

function isWrapped(message) {
  if (!message) return false;
  if (VO_KEYS.some((k) => message[k] && message[k].message)) return true;
  return !!(message.ephemeralMessage && message.ephemeralMessage.message && isWrapped(message.ephemeralMessage.message));
}

function evict() {
  while (store.size > MAX_ITEMS || totalBytes > MAX_BYTES) {
    const [id, item] = store.entries().next().value;
    totalBytes -= item.buffer.length;
    store.delete(id);
  }
}

async function save(sock, raw, inner, type) {
  const media = inner[type];
  const size = Number(media.fileLength) || 0;
  if (size > MAX_FILE) return;
  const B = await baileys.loadBaileys();
  const buffer = await B.downloadMediaMessage(
    raw, 'buffer', {},
    { logger: baileysLogger, reuploadRequest: sock.updateMediaMessage }
  );
  if (!buffer || !buffer.length) return;
  store.set(raw.key.id, {
    buffer,
    kind: KINDS[type],
    mimetype: media.mimetype,
    ptt: media.ptt,
    caption: media.caption || '',
    at: Date.now(),
  });
  totalBytes += buffer.length;
  evict();
  log.info(`Anti-view-once: saved ${KINDS[type]} (${raw.key.id})`);
}

/** Called for every incoming / own message. */
function onMessage(sock, raw) {
  try {
    if (!config.antiViewOnce || !raw || !raw.key || !raw.key.id || !raw.message) return;
    if (store.has(raw.key.id)) return;
    const inner = unwrap(raw.message);
    const type = getType(inner);
    if (!KINDS[type]) return;
    if (!isWrapped(raw.message) && !(inner[type] && inner[type].viewOnce)) return;
    save(sock, raw, inner, type).catch((e) => log.warn('Anti-view-once: download failed:', e.message));
  } catch (e) {
    log.warn('Anti-view-once error:', e.message);
  }
}

const get = (id) => store.get(id) || null;
const count = () => store.size;

module.exports = { onMessage, setEnabled, get, count, clear };
