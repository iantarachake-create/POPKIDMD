'use strict';

// Auto read • auto typing • auto recording • auto record+typing
// Settings persist in data/presence.json (env values are the defaults).

const fs = require('fs');
const path = require('path');
const config = require('./config');
const { log } = require('./logger');

const SAVE_FILE = path.join(__dirname, '..', 'data', 'presence.json');
const MODES = ['none', 'typing', 'recording', 'both'];

const subscribed = new Set();
const timers = new Map();

/* ---------------- settings ---------------- */

function loadSaved() {
  try {
    const s = JSON.parse(fs.readFileSync(SAVE_FILE, 'utf8'));
    if (typeof s.autoRead === 'boolean') config.autoRead = s.autoRead;
    if (MODES.includes(s.presenceMode)) config.presenceMode = s.presenceMode;
  } catch (_) { /* nothing saved yet */ }
}

function save() {
  try {
    fs.mkdirSync(path.dirname(SAVE_FILE), { recursive: true });
    fs.writeFileSync(SAVE_FILE, JSON.stringify({ autoRead: !!config.autoRead, presenceMode: config.presenceMode }));
  } catch (e) {
    log.warn('Could not save presence settings:', e.message);
  }
}

function setAutoRead(on) { config.autoRead = !!on; save(); }

/** Only one presence mode can be active; returns the previous one. */
function setMode(mode) {
  const prev = config.presenceMode;
  config.presenceMode = MODES.includes(mode) ? mode : 'none';
  if (config.presenceMode === 'none') for (const t of timers.values()) clearTimeout(t.id);
  save();
  return prev;
}

loadSaved();

/* ---------------- presence ---------------- */

async function setPresence(sock, chat, state) {
  try {
    if (!subscribed.has(chat)) {
      subscribed.add(chat);
      if (subscribed.size > 500) subscribed.delete(subscribed.values().next().value);
      await sock.presenceSubscribe(chat).catch(() => {});
    }
    await sock.sendPresenceUpdate(state, chat);
  } catch (_) { /* presence is best effort */ }
}

function schedule(chat, steps) {
  const old = timers.get(chat);
  if (old) clearTimeout(old.id);
  let i = 0;
  const next = () => {
    if (i >= steps.length) { timers.delete(chat); return; }
    const { delay, fn } = steps[i++];
    const id = setTimeout(async () => { await fn(); next(); }, delay);
    if (id.unref) id.unref();
    timers.set(chat, { id });
  };
  next();
}

async function showPresence(sock, chat) {
  const mode = config.presenceMode;
  if (mode === 'typing') {
    await setPresence(sock, chat, 'composing');
    schedule(chat, [{ delay: 4000, fn: () => setPresence(sock, chat, 'paused') }]);
  } else if (mode === 'recording') {
    await setPresence(sock, chat, 'recording');
    schedule(chat, [{ delay: 4000, fn: () => setPresence(sock, chat, 'paused') }]);
  } else if (mode === 'both') {
    await setPresence(sock, chat, 'composing');
    schedule(chat, [
      { delay: 2500, fn: () => setPresence(sock, chat, 'recording') },
      { delay: 2500, fn: () => setPresence(sock, chat, 'paused') },
    ]);
  }
}

/* ---------------- hook used by handler.js ---------------- */

/** Call for every incoming message. */
function onMessage(sock, raw, type) {
  try {
    if (type !== 'notify' || !raw || !raw.key || !raw.message || raw.key.fromMe) return;
    const chat = raw.key.remoteJid;
    if (!chat || chat === 'status@broadcast' || chat.endsWith('@newsletter') || chat.endsWith('@broadcast')) return;
    if (raw.message.protocolMessage || raw.message.senderKeyDistributionMessage && Object.keys(raw.message).length === 1) return;

    if (config.autoRead) sock.readMessages([raw.key]).catch(() => {});
    if (config.presenceMode !== 'none') showPresence(sock, chat);
  } catch (_) { /* never break message handling */ }
}

/* ---------------- shared on/off command body ---------------- */

const ON = new Set(['on', 'enable', 'enabled', 'activate', 'true', '1', 'yes', 'start']);
const OFF = new Set(['off', 'disable', 'disabled', 'deactivate', 'false', '0', 'no', 'stop']);

async function toggleCommand(m, { pattern, label, isOn, set, note = '' }) {
  const v = (m.args[0] || '').toLowerCase();
  if (!ON.has(v) && !OFF.has(v)) {
    return m.reply(`⚙️ *${label}* is *${isOn() ? 'ON ✅' : 'OFF ❌'}*\n\nUsage: ${m.prefix}${pattern} on | off`);
  }
  const on = ON.has(v);
  if (isOn() === on) return m.reply(`ℹ️ ${label} is already *${on ? 'ON' : 'OFF'}*.`);
  const extra = set(on);
  return m.reply(`✅ ${label} turned *${on ? 'ON' : 'OFF'}*.${on && note ? `\n${note}` : ''}${extra ? `\n${extra}` : ''}`);
}

module.exports = { onMessage, setAutoRead, setMode, toggleCommand };
