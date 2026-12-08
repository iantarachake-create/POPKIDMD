'use strict';

// Anti-delete: remembers incoming messages and re-sends them when someone
// uses "Delete for everyone". Settings persist in data/antidelete.json.

const fs = require('fs');
const path = require('path');
const config = require('./config');
const { log, baileysLogger } = require('./logger');
const baileys = require('./baileys');
const { unwrap, getType, bodyOf } = require('./serialize');
const { jidNum, localTime } = require('./utils');

const SAVE_FILE = path.join(__dirname, '..', 'data', 'antidelete.json');
const MAX_STORE = 2000;
const store = new Map(); // message id -> { raw, at }

/* ---------------- settings (env default → saved file) ---------------- */

function loadSaved() {
  try {
    const saved = JSON.parse(fs.readFileSync(SAVE_FILE, 'utf8'));
    if (typeof saved.enabled === 'boolean') config.antiDelete = saved.enabled;
    if (saved.dest === 'chat' || saved.dest === 'owner') config.antiDeleteDest = saved.dest;
  } catch (_) { /* no saved settings yet */ }
}

function saveSettings() {
  try {
    fs.mkdirSync(path.dirname(SAVE_FILE), { recursive: true });
    fs.writeFileSync(SAVE_FILE, JSON.stringify({ enabled: !!config.antiDelete, dest: config.antiDeleteDest }));
  } catch (e) {
    log.warn('Could not save antidelete settings:', e.message);
  }
}

function setEnabled(on) { config.antiDelete = !!on; if (!on) store.clear(); saveSettings(); }
function setDest(dest) { config.antiDeleteDest = dest === 'chat' ? 'chat' : 'owner'; saveSettings(); }

loadSaved();

/* ---------------- helpers ---------------- */

const MEDIA = {
  imageMessage: 'image',
  videoMessage: 'video',
  audioMessage: 'audio',
  stickerMessage: 'sticker',
  documentMessage: 'document',
};

const isRevoke = (pm) => pm && (pm.type === 0 || pm.type === 'REVOKE');

function remember(raw) {
  const inner = unwrap(raw.message);
  const type = getType(inner);
  if (!type || type === 'reactionMessage' || type === 'senderKeyDistributionMessage') return;
  if (raw.key.fromMe) return; // only other people's messages
  store.set(raw.key.id, { raw, at: Date.now() });
  if (store.size > MAX_STORE) store.delete(store.keys().next().value);
}

// real phone number when WhatsApp gave us a LID
function phoneOf(key, isGroup) {
  const pn = isGroup ? key.participantAlt : key.remoteJidAlt;
  const main = isGroup ? key.participant : key.remoteJid;
  return jidNum(pn && pn.endsWith('@s.whatsapp.net') ? pn : main);
}

async function downloadMedia(sock, raw) {
  const B = await baileys.loadBaileys();
  return B.downloadMediaMessage(
    raw, 'buffer', {},
    { logger: baileysLogger, reuploadRequest: sock.updateMediaMessage }
  );
}

function ownerJid(sock) {
  return config.owners[0] ? `${config.owners[0]}@s.whatsapp.net` : `${jidNum(sock.user.id)}@s.whatsapp.net`;
}

async function chatName(sock, chat) {
  if (!chat.endsWith('@g.us')) return 'Private chat';
  try {
    const meta = await require('./handler').getGroup(sock, chat);
    return meta.subject || 'Group';
  } catch (_) { return 'Group'; }
}

/* ---------------- recover a deleted message ---------------- */

async function recover(sock, revokeRaw, pm) {
  const entry = store.get(pm.key.id);
  if (!entry) return;
  store.delete(pm.key.id);

  const raw = entry.raw;
  const chat = raw.key.remoteJid;
  const isGroup = chat.endsWith('@g.us');
  const inner = unwrap(raw.message);
  const type = getType(inner);

  const senderNum = phoneOf(raw.key, isGroup);
  const deleterKey = revokeRaw.key;
  const deleterNum = phoneOf(deleterKey, isGroup);
  const byOther = isGroup && deleterNum && deleterNum !== senderNum;

  const text = bodyOf(inner, type);
  const header =
    `🗑️ *ANTIDELETE*\n\n` +
    `👤 From: ${raw.pushName ? `${raw.pushName} ` : ''}(+${senderNum})\n` +
    (byOther ? `🧹 Deleted by: +${deleterNum}\n` : '') +
    `💬 Chat: ${await chatName(sock, chat)}\n` +
    `🕒 Time: ${localTime()}`;

  const dest = config.antiDeleteDest === 'chat' ? chat : ownerJid(sock);
  const send = (content) => sock.sendMessage(dest, content);

  const kind = MEDIA[type];
  if (kind) {
    let buffer;
    try {
      buffer = await downloadMedia(sock, raw);
    } catch (e) {
      log.warn('Antidelete: media download failed:', e.message);
    }
    if (!buffer) {
      return send({ text: `${header}\n\n📎 ${kind} message\n⚠️ The file could not be recovered (it had already expired).${text ? `\n\n💬 ${text}` : ''}` });
    }
    const content = inner[type];
    if (kind === 'image') return send({ image: buffer, caption: `${header}${text ? `\n\n💬 ${text}` : ''}` });
    if (kind === 'video') return send({ video: buffer, mimetype: content.mimetype || 'video/mp4', caption: `${header}${text ? `\n\n💬 ${text}` : ''}` });
    if (kind === 'document') {
      return send({ document: buffer, mimetype: content.mimetype || 'application/octet-stream', fileName: content.fileName || 'file', caption: header });
    }
    // audio / sticker cannot carry a caption → send the details first
    await send({ text: header });
    if (kind === 'audio') return send({ audio: buffer, mimetype: content.mimetype || 'audio/ogg; codecs=opus', ptt: !!content.ptt });
    return send({ sticker: buffer });
  }

  if (type === 'locationMessage' || type === 'liveLocationMessage') {
    await send({ text: `${header}\n\n📍 Location` });
    return send({ location: { degreesLatitude: inner[type].degreesLatitude, degreesLongitude: inner[type].degreesLongitude } });
  }
  if (type === 'contactMessage') {
    await send({ text: `${header}\n\n👤 Contact card` });
    return send({ contacts: { displayName: inner[type].displayName || 'Contact', contacts: [{ vcard: inner[type].vcard }] } });
  }

  return send({ text: `${header}\n\n💬 ${text || '[unsupported message type]'}` });
}

/* ---------------- hook used by handler.js ---------------- */

/** Call for every incoming message. */
function onMessage(sock, raw, type) {
  try {
    if (!config.antiDelete || !raw || !raw.key || !raw.message) return;
    const chat = raw.key.remoteJid;
    if (!chat || chat === 'status@broadcast' || chat.endsWith('@newsletter') || chat.endsWith('@broadcast')) return;

    const pm = raw.message.protocolMessage;
    if (pm) {
      if (isRevoke(pm) && pm.key && type === 'notify') {
        recover(sock, raw, pm).catch((e) => log.warn('Antidelete error:', e.message));
      }
      return;
    }
    remember(raw);
  } catch (_) { /* never break message handling */ }
}

module.exports = { onMessage, setEnabled, setDest };
