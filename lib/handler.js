'use strict';

const config = require('./config');
const { findCommand } = require('./commands');
const { serialize } = require('./serialize');
const { log } = require('./logger');
const autos = require('./autos');
const antidelete = require('./antidelete');
const presence = require('./presence');
const vv = require('./vv');
const { jidNum } = require('./utils');

/* ---------- message cache (Baileys getMessage for retries) ---------- */
const msgStore = new Map();
const MAX_STORE = 1000;
function remember(raw) {
  if (!raw || !raw.key || !raw.key.id || !raw.message) return;
  msgStore.set(raw.key.id, raw.message);
  if (msgStore.size > MAX_STORE) msgStore.delete(msgStore.keys().next().value);
}
const getMessage = async (key) => msgStore.get(key.id);

/* ---------- group metadata cache ---------- */
const groupCache = new Map();
const GROUP_TTL = 60 * 1000;

async function getGroup(sock, jid, force = false) {
  const hit = groupCache.get(jid);
  if (!force && hit && Date.now() - hit.at < GROUP_TTL) return hit.data;
  const data = await sock.groupMetadata(jid);
  groupCache.set(jid, { data, at: Date.now() });
  return data;
}
const cachedGroupMetadata = async (jid) => {
  const hit = groupCache.get(jid);
  return hit ? hit.data : undefined;
};
const invalidateGroup = (jid) => groupCache.delete(jid);

/* ---------- permission helpers ---------- */
function ownerNumbers(sock) {
  const set = new Set(config.owners);
  for (const j of [sock.user && sock.user.id, sock.user && sock.user.lid]) if (j) set.add(jidNum(j));
  return set;
}

function isAdminOf(participants, jids) {
  const nums = jids.filter(Boolean).map(jidNum);
  return participants.some((p) => {
    if (!p.admin) return false;
    return [p.id, p.lid, p.phoneNumber, p.jid].some((x) => x && nums.includes(jidNum(x)));
  });
}

/* ---------- main handler ---------- */
async function processOne(sock, raw) {
  if (!raw || !raw.message || !raw.key) return;
  remember(raw);

  const chat = raw.key.remoteJid;
  if (!chat) return;

  if (chat === 'status@broadcast') return; // handled by lib/autos.js
  if (chat.endsWith('@newsletter') || chat.endsWith('@broadcast')) return;

  const m = serialize(sock, raw);
  if (!m || !m.body) return;

  // find prefix
  let prefix = null;
  for (const p of config.prefixes) {
    if (m.body.startsWith(p)) { prefix = p; break; }
  }
  if (prefix === null) return;

  const rest = m.body.slice(prefix.length).trimStart();
  const match = rest.match(/^(\S+)(?:\s+([\s\S]*))?$/);
  if (!match) return;

  const name = match[1].toLowerCase();
  const command = findCommand(name);
  if (!command) return;

  m.prefix = prefix;
  m.command = name;
  m.text = (match[2] || '').trim();
  m.q = m.text;
  m.args = m.text ? m.text.split(/\s+/) : [];

  const owners = ownerNumbers(sock);
  m.isOwner = m.fromMe || [m.sender, m.senderAlt].filter(Boolean).some((j) => owners.has(jidNum(j)));

  if (config.autoRead) sock.readMessages([raw.key]).catch(() => {});

  if (config.mode === 'private' && !m.isOwner) return;
  if (command.owner && !m.isOwner) return m.reply('❌ This command is for the *owner* only.');
  if (command.group && !m.isGroup) return m.reply('❌ This command only works in *groups*.');
  if (command.private && m.isGroup) return m.reply('❌ This command only works in *private chat*.');

  if (m.isGroup && (command.group || command.admin || command.botAdmin)) {
    try {
      const meta = await getGroup(sock, m.chat);
      m.groupMetadata = meta;
      m.participants = meta.participants || [];
      m.isAdmin = isAdminOf(m.participants, [m.sender, m.senderAlt]);
      m.isBotAdmin = isAdminOf(m.participants, [sock.user && sock.user.id, sock.user && sock.user.lid]);
    } catch (e) {
      return m.reply(`❌ Could not read group info: ${e.message}`);
    }
    if (command.admin && !m.isAdmin && !m.isOwner) return m.reply('❌ This command is for *group admins* only.');
    if (command.botAdmin && !m.isBotAdmin) return m.reply('❌ I need to be a *group admin* to do that.');
  }

  const ctx = {
    args: m.args,
    text: m.text,
    prefix,
    command: name,
    isOwner: m.isOwner,
    isGroup: m.isGroup,
    isAdmin: m.isAdmin,
    isBotAdmin: m.isBotAdmin,
    participants: m.participants,
    groupMetadata: m.groupMetadata,
  };

  try {
    await command.handler(sock, m, ctx);
  } catch (e) {
    log.error(`Command "${name}" failed:`, e);
    await m.reply(`❌ Error: ${e.message || e}`).catch(() => {});
  }
}

function handleMessages(sock, { messages, type }) {
  for (const raw of messages) {
    autos.onMessage(sock, raw);              // status view/react + channel react
    antidelete.onMessage(sock, raw, type);   // remember messages / recover deleted ones
    presence.onMessage(sock, raw, type);     // auto read + typing / recording presence
    vv.onMessage(sock, raw);                 // owner emoji-reply on a view-once → save to own chat
  }
  if (type !== 'notify') return;
  for (const raw of messages) {
    processOne(sock, raw).catch((e) => log.error('Handler error:', e));
  }
}

module.exports = { handleMessages, getMessage, cachedGroupMetadata, invalidateGroup, getGroup };
