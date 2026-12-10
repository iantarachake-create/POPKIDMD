'use strict';

// Anti-link: deletes links posted in groups (optionally warns / kicks the sender).
// Settings + warn counts persist in data/antilink.json.
//   modes: off | delete | warn | kick

const fs = require('fs');
const path = require('path');
const { log } = require('./logger');
const { serialize } = require('./serialize');
const { jidNum } = require('./utils');

const SAVE_FILE = path.join(__dirname, '..', 'data', 'antilink.json');
const DEFAULT_WARN_LIMIT = 3;
const MODES = ['off', 'delete', 'warn', 'kick'];

/* ---------------- storage ---------------- */

let db = { groups: {}, warns: {} };
try {
  const saved = JSON.parse(fs.readFileSync(SAVE_FILE, 'utf8'));
  if (saved && typeof saved === 'object') db = { groups: saved.groups || {}, warns: saved.warns || {} };
} catch (_) { /* no saved settings yet */ }

function save() {
  try {
    fs.mkdirSync(path.dirname(SAVE_FILE), { recursive: true });
    fs.writeFileSync(SAVE_FILE, JSON.stringify(db));
  } catch (e) {
    log.warn('Could not save antilink settings:', e.message);
  }
}

const group = (jid) => {
  if (!db.groups[jid]) db.groups[jid] = { mode: 'off', warnLimit: DEFAULT_WARN_LIMIT, trusted: [] };
  return db.groups[jid];
};

const getSettings = (jid) => ({ ...group(jid), trusted: [...group(jid).trusted] });

function setMode(jid, mode) {
  group(jid).mode = MODES.includes(mode) ? mode : 'off';
  save();
}

function setWarnLimit(jid, n) {
  group(jid).warnLimit = n;
  save();
}

const normLink = (l) => String(l || '').toLowerCase().trim().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/+$/, '');

function addTrusted(jid, link) {
  const g = group(jid);
  const n = normLink(link);
  if (!n || g.trusted.includes(n)) return false;
  g.trusted.push(n);
  save();
  return true;
}

function removeTrusted(jid, link) {
  const g = group(jid);
  const n = normLink(link);
  const i = g.trusted.indexOf(n);
  if (i === -1) return false;
  g.trusted.splice(i, 1);
  save();
  return true;
}

function addWarn(jid, user) {
  if (!db.warns[jid]) db.warns[jid] = {};
  db.warns[jid][user] = (db.warns[jid][user] || 0) + 1;
  save();
  return db.warns[jid][user];
}

function resetWarn(jid, user) {
  if (db.warns[jid] && db.warns[jid][user]) {
    delete db.warns[jid][user];
    save();
  }
}

/* ---------------- link detection ---------------- */

const LINK_RE = /(?:https?:\/\/|www\.)[^\s]+|(?:chat\.whatsapp\.com|wa\.me|t\.me|discord\.gg|bit\.ly|tinyurl\.com)\/[^\s]*|(?<![@\w.-])[a-z0-9-]+\.(?:com|net|org|io|xyz|info|biz|site|online|app|link|gg|tk|ml|ly|co)\b(?:\/[^\s]*)?/gi;

const findLinks = (text) => (String(text || '').match(LINK_RE) || []).map((l) => l.replace(/[),.!?]+$/, ''));

/* ---------------- group's own invite link (always allowed) ---------------- */

const inviteCache = new Map(); // jid -> { code, at }
async function groupInviteCode(sock, jid) {
  const hit = inviteCache.get(jid);
  if (hit && Date.now() - hit.at < 10 * 60 * 1000) return hit.code;
  try {
    const code = await sock.groupInviteCode(jid);
    inviteCache.set(jid, { code, at: Date.now() });
    return code;
  } catch (_) {
    return null;
  }
}

/* ---------------- hook used by handler.js ---------------- */

/**
 * Call for every incoming message.
 * helpers = { getGroup, isAdminOf, ownerNumbers } from handler.js
 */
async function onMessage(sock, raw, type, helpers) {
  try {
    if (type !== 'notify' || !raw || !raw.key || !raw.message) return;
    const chat = raw.key.remoteJid;
    if (!chat || !chat.endsWith('@g.us') || raw.key.fromMe) return;

    const settings = db.groups[chat];
    if (!settings || settings.mode === 'off') return;

    const m = serialize(sock, raw);
    if (!m || !m.body) return;

    const links = findLinks(m.body);
    if (!links.length) return;

    // group metadata → skip admins / owner, and make sure the bot can act
    const meta = await helpers.getGroup(sock, chat);
    const participants = meta.participants || [];
    const botIds = [sock.user && sock.user.id, sock.user && sock.user.lid];
    if (!helpers.isAdminOf(participants, botIds)) return; // bot is not admin → can't delete

    const senderIds = [m.sender, m.senderAlt];
    if (helpers.isAdminOf(participants, senderIds)) return;
    const owners = helpers.ownerNumbers(sock);
    if (senderIds.filter(Boolean).some((j) => owners.has(jidNum(j)))) return;

    // allowed links: this group's own invite + trusted links
    const code = links.some((l) => /chat\.whatsapp\.com\//i.test(l)) ? await groupInviteCode(sock, chat) : null;
    const bad = links.filter((l) => {
      const n = normLink(l);
      if (code && n.includes(`chat.whatsapp.com/${code.toLowerCase()}`)) return false;
      return !settings.trusted.some((t) => n.startsWith(t));
    });
    if (!bad.length) return;

    // 1) delete the message
    await sock.sendMessage(chat, { delete: raw.key }).catch(() => {});
    if (settings.mode === 'delete') return;

    const userJid = raw.key.participant || m.sender;
    const tag = `@${jidNum(userJid)}`;

    // 2) kick straight away
    if (settings.mode === 'kick') {
      await sock.groupParticipantsUpdate(chat, [userJid], 'remove').catch(() => {});
      await sock.sendMessage(chat, { text: `🚫 ${tag} was removed for posting a link.`, mentions: [userJid] });
      return;
    }

    // 3) warn, kick at the limit
    const count = addWarn(chat, userJid);
    const limit = settings.warnLimit || DEFAULT_WARN_LIMIT;
    if (count >= limit) {
      resetWarn(chat, userJid);
      await sock.groupParticipantsUpdate(chat, [userJid], 'remove').catch(() => {});
      await sock.sendMessage(chat, { text: `🚫 ${tag} reached ${limit}/${limit} warnings and was removed for posting links.`, mentions: [userJid] });
    } else {
      await sock.sendMessage(chat, { text: `⚠️ ${tag} links are not allowed here.\nWarning *${count}/${limit}*`, mentions: [userJid] });
    }
  } catch (e) {
    log.warn('Antilink error:', e.message);
  }
}

module.exports = {
  onMessage, getSettings, setMode, setWarnLimit, addTrusted, removeTrusted, MODES, DEFAULT_WARN_LIMIT
};
