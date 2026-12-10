'use strict';

/**
 * Emoji-reply view-once saver.
 * The owner replies to a view-once photo / video / voice note with ONLY an emoji (e.g. 😍)
 * and the media is saved to the bot's own chat. Hooked from lib/handler.js → vv.onMessage().
 * Never throws — every failure is swallowed so it can't crash the message handler.
 */

const config = require('./config');
const { log } = require('./logger');
const { loadBaileys } = require('./baileys');
const { baileysLogger } = require('./logger');
const { unwrap, getType } = require('./serialize');
const { normJid, jidNum } = require('./utils');

const MEDIA = { imageMessage: 'image', videoMessage: 'video', audioMessage: 'audio' };
const VO_WRAPPERS = ['viewOnceMessage', 'viewOnceMessageV2', 'viewOnceMessageV2Extension'];
const hasKeys = (c) => !!(c && (c.mediaKey || c.directPath || c.url));

// a message that is nothing but one emoji (skin tones / ZWJ / variation selectors allowed)
const EMOJI_ONLY = /^\s*(?:\p{Extended_Pictographic}|\p{Emoji_Presentation})(?:\uFE0F|\u200D|\p{Emoji_Modifier}|\p{Extended_Pictographic})*\s*$/u;

const seen = new Set();
const markSeen = (id) => {
  seen.add(id);
  if (seen.size > 500) seen.delete(seen.values().next().value);
};

const box = (title, body) => {
  const lines = String(body).split('\n').map((l) => (l.startsWith('│') ? l : `│ ${l}`)).join('\n');
  return `╭─❏ 「 ${title} 」\n${lines}\n╰───────────────\n> ©𝐏𝐨𝐰𝐞𝐫𝐞𝐝 𝐁𝐲 𝐏𝐎𝐏𝐊𝐈𝐃 𝐌𝐃`;
};

const isViewOnceWrapped = (msg) => !!msg && VO_WRAPPERS.some((w) => msg[w]);

function isOwner(sock, raw) {
  if (raw.key.fromMe) return true;
  const who = raw.key.participant || raw.key.participantAlt || raw.key.remoteJidAlt || raw.key.remoteJid;
  const owners = new Set(config.owners);
  for (const j of [sock.user && sock.user.id, sock.user && sock.user.lid]) if (j) owners.add(jidNum(j));
  return [raw.key.participant, raw.key.participantAlt, raw.key.remoteJid, raw.key.remoteJidAlt]
    .filter(Boolean).some((j) => owners.has(jidNum(j))) || owners.has(jidNum(who));
}

/** Pull the media part (and whether it is view-once) from a quoted/cached message. */
function mediaOf(msg) {
  if (!msg) return null;
  const inner = unwrap(msg);
  const type = getType(inner);
  if (!MEDIA[type] || !inner[type]) return null;
  return { kind: MEDIA[type], content: inner[type], inner, viewOnce: isViewOnceWrapped(msg) || !!inner[type].viewOnce };
}

async function download(sock, found, key) {
  const B = await loadBaileys();
  try {
    const stream = await B.downloadContentFromMessage(found.content, found.kind);
    const chunks = [];
    for await (const c of stream) chunks.push(c);
    const buf = Buffer.concat(chunks);
    if (buf.length) return buf;
  } catch (_) { /* fall through */ }
  return B.downloadMediaMessage(
    { key, message: found.inner }, 'buffer', {},
    { logger: baileysLogger, reuploadRequest: sock.updateMediaMessage }
  );
}

async function handle(sock, raw) {
  const message = unwrap(raw.message);
  const type = getType(message);
  if (type !== 'extendedTextMessage') return;                 // a reply carrying text
  const content = message.extendedTextMessage;
  if (!EMOJI_ONLY.test(content.text || '')) return;

  const ctx = content.contextInfo;
  if (!ctx || !ctx.quotedMessage || !ctx.stanzaId) return;
  if (!isOwner(sock, raw)) return;

  // prefer the bot's cached original (full keys + view-once wrapper), then the quote itself
  let cached = null;
  try { cached = await require('./handler').getMessage({ id: ctx.stanzaId }); } catch (_) { /* no cache */ }

  let found = null;
  for (const src of [cached, ctx.quotedMessage]) {
    const f = mediaOf(src);
    if (f && hasKeys(f.content)) { found = f; if (f.viewOnce) break; }
  }
  if (!found) return;
  // the quote may have lost its view-once wrapper; the cached original is the reliable check
  if (!found.viewOnce && !(cached && mediaOf(cached) && mediaOf(cached).viewOnce)) return;

  markSeen(raw.key.id);
  const sender = normJid(ctx.participant || (raw.key.remoteJid.endsWith('@g.us') ? undefined : raw.key.remoteJid));
  const dest = normJid(sock.user.id);
  const key = { remoteJid: raw.key.remoteJid, id: ctx.stanzaId, participant: ctx.participant };

  const buffer = await download(sock, found, key);
  if (!buffer || !buffer.length) return;

  const caption = box(
    'VIEW ONCE SAVED',
    `Sender: @${jidNum(sender) || 'Unknown'}\n│ 📍 Chat: ${raw.key.remoteJid.endsWith('@g.us') ? 'Group' : 'DM'}\n│ \n│ Saved before it could disappear.`
  );
  const mentions = sender ? [sender] : [];
  const c = found.content;

  if (found.kind === 'image') {
    await sock.sendMessage(dest, { image: buffer, caption, mentions, mimetype: c.mimetype || 'image/jpeg' });
  } else if (found.kind === 'video') {
    await sock.sendMessage(dest, { video: buffer, caption, mentions, mimetype: c.mimetype || 'video/mp4' });
  } else {
    await sock.sendMessage(dest, { audio: buffer, ptt: c.ptt !== false, mimetype: c.mimetype || 'audio/ogg; codecs=opus' });
    await sock.sendMessage(dest, { text: caption, mentions });
  }
}

/** Called for every incoming message from lib/handler.js */
function onMessage(sock, raw) {
  try {
    if (!raw || !raw.key || !raw.message || !raw.key.remoteJid) return;
    if (raw.key.remoteJid === 'status@broadcast' || raw.key.remoteJid.endsWith('@newsletter')) return;
    if (seen.has(raw.key.id)) return;
    const ts = Number(raw.messageTimestamp) || 0;
    if (ts && Date.now() / 1000 - ts > 60) return;             // ignore history / old messages
    handle(sock, raw).catch((e) => log.warn('vv:', e && e.message ? e.message : e));
  } catch (e) {
    log.warn('vv:', e && e.message ? e.message : e);
  }
}

module.exports = { onMessage };
