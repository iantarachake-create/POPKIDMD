'use strict';

const { jidNum, normJid } = require('./utils');

const WRAPPERS = [
  'ephemeralMessage',
  'viewOnceMessage',
  'viewOnceMessageV2',
  'viewOnceMessageV2Extension',
  'documentWithCaptionMessage',
];

function unwrap(message) {
  let msg = message;
  for (let i = 0; i < 5 && msg; i++) {
    let inner = null;
    for (const w of WRAPPERS) {
      if (msg[w] && msg[w].message) { inner = msg[w].message; break; }
    }
    if (!inner) break;
    msg = inner;
  }
  return msg;
}

function getType(message) {
  if (!message) return '';
  return Object.keys(message).find((k) => k !== 'messageContextInfo' && k !== 'senderKeyDistributionMessage') || '';
}

function bodyOf(message, type) {
  const c = message && message[type];
  if (!c) return '';
  switch (type) {
    case 'conversation': return c;
    case 'extendedTextMessage': return c.text || '';
    case 'imageMessage':
    case 'videoMessage':
    case 'documentMessage': return c.caption || '';
    case 'buttonsResponseMessage': return c.selectedButtonId || '';
    case 'listResponseMessage': return (c.singleSelectReply && c.singleSelectReply.selectedRowId) || '';
    case 'templateButtonReplyMessage': return c.selectedId || '';
    case 'interactiveResponseMessage':
      try { return JSON.parse(c.nativeFlowResponseMessage.paramsJson).id || ''; } catch (_) { return ''; }
    default: return typeof c === 'string' ? c : '';
  }
}

/** Turn a raw Baileys message into a friendly `m` object. */
function serialize(sock, raw) {
  const key = raw.key;
  const message = unwrap(raw.message);
  if (!key || !key.remoteJid || !message) return null;

  const type = getType(message);
  if (!type || type === 'protocolMessage') return null;

  const chat = key.remoteJid;
  const isGroup = chat.endsWith('@g.us');
  const fromMe = !!key.fromMe;
  const botJid = normJid(sock.user && sock.user.id);

  const sender = normJid(fromMe ? botJid : isGroup ? key.participant : chat);
  const senderAlt = normJid(
    fromMe ? sock.user && sock.user.lid : isGroup ? key.participantAlt : key.remoteJidAlt
  );

  const ctx = message[type] && typeof message[type] === 'object' ? message[type].contextInfo : null;

  let quoted = null;
  if (ctx && ctx.quotedMessage) {
    const qm = unwrap(ctx.quotedMessage);
    const qt = getType(qm);
    const qSender = normJid(ctx.participant || (isGroup ? undefined : chat));
    quoted = {
      id: ctx.stanzaId,
      sender: qSender,
      message: qm,
      type: qt,
      body: bodyOf(qm, qt),
      key: { remoteJid: chat, id: ctx.stanzaId, participant: ctx.participant, fromMe: qSender === botJid },
    };
  }

  const m = {
    raw,
    key,
    id: key.id,
    chat,
    from: chat,
    isGroup,
    fromMe,
    sender,
    senderAlt,
    botJid,
    pushName: raw.pushName || '',
    type,
    message,
    body: bodyOf(message, type),
    mentions: (ctx && ctx.mentionedJid) || [],
    quoted,
    // filled by the handler
    prefix: '',
    command: '',
    text: '',
    q: '',
    args: [],
    isOwner: false,
    isAdmin: false,
    isBotAdmin: false,
    groupMetadata: null,
    participants: [],
  };

  m.reply = (content, opts = {}) => {
    const payload = typeof content === 'string' ? { text: content, ...opts } : { ...content, ...opts };
    return sock.sendMessage(chat, payload, { quoted: raw });
  };

  m.react = (emoji) => sock.sendMessage(chat, { react: { text: emoji, key } });

  /** Target user: @mention → replied message sender → number typed in the text */
  m.getTarget = () => {
    if (m.mentions.length) return m.mentions[0];
    if (m.quoted && m.quoted.sender) return m.quoted.sender;
    const num = (m.text || '').replace(/[^0-9]/g, '');
    if (num.length >= 7) return `${num}@s.whatsapp.net`;
    return null;
  };

  return m;
}

module.exports = { serialize, unwrap, getType, bodyOf, jidNum };
