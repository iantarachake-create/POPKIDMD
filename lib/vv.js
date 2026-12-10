'use strict';

/**
 * View-once saver.
 *   • `.vv` (plugins/vv.js) — reply to a view-once message
 *   • auto mode — when the OWNER replies to a view-once message with only an emoji,
 *     the media is saved to the bot's own chat ("message yourself").
 */

const config = require('./config');
const { loadBaileys } = require('./baileys');
const { jidNum, normJid } = require('./utils');
const { log } = require('./logger');

const VO_WRAPPERS = ['viewOnceMessageV2Extension', 'viewOnceMessageV2', 'viewOnceMessage'];
const OTHER_WRAPPERS = ['ephemeralMessage', 'documentWithCaptionMessage'];
const KINDS = { imageMessage: 'image', videoMessage: 'video', audioMessage: 'audio' };

const state = { enabled: String(process.env.VV_EMOJI || 'on').toLowerCase() !== 'off' };
const done = new Set();   // quoted message ids already saved by auto mode

// WhatsApp removes the media keys from the copy of a view-once message that is embedded in a reply,
// so the only usable copy is the one that arrived normally. We keep a small cache of those.
const arrived = new Map();   // message id -> { key, message, type, kind, media }
const MAX_ARRIVED = 300;

const hasKeys = (media) => !!(media && (media.url || media.directPath || media.mediaKey));

/** Peel ephemeral / document wrappers, remembering whether a view-once wrapper was on the way. */
function peel(message) {
  let msg = message;
  let viewOnce = false;
  for (let i = 0; i < 6 && msg; i++) {
    let inner = null;
    for (const w of VO_WRAPPERS) if (msg[w] && msg[w].message) { inner = msg[w].message; viewOnce = true; break; }
    if (!inner) for (const w of OTHER_WRAPPERS) if (msg[w] && msg[w].message) { inner = msg[w].message; break; }
    if (!inner) break;
    msg = inner;
  }
  return { message: msg, viewOnce };
}

const typeOf = (message) =>
  message ? Object.keys(message).find((k) => k !== 'messageContextInfo' && k !== 'senderKeyDistributionMessage') || '' : '';

/** Remember an incoming view-once photo/video/voice note (with its media keys) so it can be saved later. */
function remember(raw) {
  try {
    if (!raw || !raw.key || !raw.key.id || !raw.message) return;
    const { message, viewOnce } = peel(raw.message);
    const type = typeOf(message);
    const kind = KINDS[type];
    if (!kind) return;
    const media = message[type];
    if (!(viewOnce || media.viewOnce === true) || !hasKeys(media)) return;
    arrived.set(raw.key.id, { key: raw.key, message, type, kind, media });
    if (arrived.size > MAX_ARRIVED) arrived.delete(arrived.keys().next().value);
  } catch (_) { /* never break message handling */ }
}

/** The message a raw message replies to, described for saving. null if it doesn't reply to media. */
function quotedMedia(raw) {
  const top = peel(raw && raw.message).message;
  const t = typeOf(top);
  const ctx = top && top[t] && typeof top[t] === 'object' ? top[t].contextInfo : null;
  if (!ctx || !ctx.quotedMessage) return null;

  const { message, viewOnce } = peel(ctx.quotedMessage);
  const type = typeOf(message);
  const kind = KINDS[type];
  if (!kind) return null;
  const media = message[type];

  const q = {
    id: ctx.stanzaId,
    sender: ctx.participant || raw.key.remoteJid,
    key: { remoteJid: raw.key.remoteJid, id: ctx.stanzaId, participant: ctx.participant, fromMe: false },
    message, type, kind, media,
    isViewOnce: viewOnce || media.viewOnce === true,
  };

  // prefer the original copy that arrived with working media keys
  const original = arrived.get(ctx.stanzaId);
  if (original) {
    Object.assign(q, { key: original.key, message: original.message, type: original.type, kind: original.kind, media: original.media, isViewOnce: true });
  }
  return q;
}

/** Download a quoted media item and send it to the bot's own chat. */
async function saveToSelf(sock, q, { isGroup }) {
  if (!hasKeys(q.media)) throw new Error('STRIPPED');
  const { downloadMediaMessage } = await loadBaileys();
  const buffer = await downloadMediaMessage({ key: q.key, message: q.message }, 'buffer', {}, { reuploadRequest: sock.updateMediaMessage });
  if (!buffer || !buffer.length) throw new Error('EMPTY');

  const dest = normJid(sock.user && sock.user.id);
  const from = q.sender ? `@${jidNum(q.sender)}` : 'Unknown';
  const caption =
    `👁️ *View-once saved*\n\n👤 From: ${from}\n📍 Chat: ${isGroup ? 'Group' : 'DM'}` +
    (q.media.caption ? `\n\n${q.media.caption}` : '');
  const mentions = q.sender ? [normJid(q.sender)] : [];

  if (q.kind === 'image') await sock.sendMessage(dest, { image: buffer, caption, mentions });
  else if (q.kind === 'video') await sock.sendMessage(dest, { video: buffer, caption, mentions });
  else {
    await sock.sendMessage(dest, { audio: buffer, ptt: q.media.ptt !== false, mimetype: q.media.mimetype || 'audio/ogg; codecs=opus' });
    await sock.sendMessage(dest, { text: caption, mentions });
  }
}

/* ------------------------------------------------------------------ */
/* auto mode: owner replies to a view-once with an emoji               */
/* ------------------------------------------------------------------ */

// at least one real emoji, and nothing but emoji / joiners / spaces
const EMOJI_ONLY = /^(?:\p{Extended_Pictographic}|\p{Regional_Indicator}|\p{Emoji_Modifier}|\u200d|\ufe0f|\u20e3|\s)+$/u;
const HAS_EMOJI = /\p{Extended_Pictographic}|\p{Regional_Indicator}/u;

function replyText(raw) {
  const top = peel(raw && raw.message).message;
  const t = typeOf(top);
  const c = top && top[t];
  if (t === 'conversation') return String(c || '');
  if (t === 'extendedTextMessage') return String((c && c.text) || '');
  return '';
}

function isOwnerMessage(sock, raw) {
  if (raw.key.fromMe) return true;
  const owners = new Set(config.owners);
  for (const j of [sock.user && sock.user.id, sock.user && sock.user.lid]) if (j) owners.add(jidNum(j));
  const sender = raw.key.participant || raw.key.remoteJid;
  return [sender, raw.key.participantAlt, raw.key.remoteJidAlt].filter(Boolean).some((j) => owners.has(jidNum(j)));
}

async function onMessage(sock, raw) {
  remember(raw);   // always cache view-once arrivals (needed by .vv even when auto mode is off)
  try {
    if (!state.enabled || !raw || !raw.key || !raw.message) return;
    const chat = raw.key.remoteJid;
    if (!chat || chat === 'status@broadcast' || chat.endsWith('@newsletter') || chat.endsWith('@broadcast')) return;

    const text = replyText(raw).trim();
    if (!text || text.length > 24 || !EMOJI_ONLY.test(text) || !HAS_EMOJI.test(text)) return;
    if (!isOwnerMessage(sock, raw)) return;           // only YOUR emoji replies trigger a save

    const q = quotedMedia(raw);
    if (!q || !q.isViewOnce || done.has(q.id)) return;
    done.add(q.id);
    if (done.size > 300) done.delete(done.values().next().value);

    await saveToSelf(sock, q, { isGroup: chat.endsWith('@g.us') });
  } catch (e) {
    // silent by design — auto mode must never spam errors into chats
    log.warn(`[vv auto] ${e.message}`);
  }
}

module.exports = { state, onMessage, remember, quotedMedia, saveToSelf, hasKeys, KINDS };
