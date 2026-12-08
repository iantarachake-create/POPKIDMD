'use strict';

// Auto status view • auto status react • auto channel reactions • auto follow newsletter
// (extracted from the old bot and adapted to POPKID MD's config / logger)

const config = require('./config');
const { log } = require('./logger');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

const seenStatus = new Set();
const lidPhoneCache = new Map();
let lastReactAt = 0;

/* ---------------- helpers ---------------- */

const isStatusKey = (key) =>
  !!key && (key.remoteJid === 'status@broadcast' || key.remoteJidAlt === 'status@broadcast');

// Poster can arrive as participant / participantAlt / remoteJidAlt, sometimes as @lid
function rawStatusPoster(key) {
  const c = [key.participant, key.participantAlt, key.remoteJidAlt].filter((j) => j && j !== 'status@broadcast');
  return c.find((j) => !j.endsWith('@lid')) || c[0] || '';
}

function cacheLidPhone(lidNum, phoneNum) {
  if (!lidNum || !phoneNum || lidNum === phoneNum) return;
  lidPhoneCache.set(lidNum, phoneNum);
}

// Reacting with an @lid in key.participant fails silently, so resolve it to the real number
async function resolveStatusParticipant(sock, rawMsg) {
  const rawParticipant = rawMsg.key.participant;
  if (!rawParticipant || !rawParticipant.endsWith('@lid')) return rawParticipant;

  const lidNum = rawParticipant.split('@')[0].split(':')[0];

  const cached = lidPhoneCache.get(lidNum);
  if (cached) return `${cached}@s.whatsapp.net`;

  const rawPn = rawMsg.key.participantPn || rawMsg.key.senderPn || rawMsg.participantPn;
  if (rawPn) {
    const resolved = rawPn.includes('@') ? rawPn : `${rawPn}@s.whatsapp.net`;
    cacheLidPhone(lidNum, resolved.split('@')[0].split(':')[0]);
    return resolved;
  }

  const store = sock.signalRepository && sock.signalRepository.lidMapping;
  if (store && store.getPNForLID) {
    for (const variant of [rawParticipant, `${lidNum}:0@lid`, `${lidNum}@lid`]) {
      try {
        const pn = await store.getPNForLID(variant);
        if (pn && typeof pn === 'string') {
          const phoneNum = pn.split('@')[0].split(':')[0].replace(/[^0-9]/g, '');
          if (phoneNum.length >= 7 && phoneNum !== lidNum) {
            cacheLidPhone(lidNum, phoneNum);
            return `${phoneNum}@s.whatsapp.net`;
          }
        }
      } catch (_) { /* try next variant */ }
    }
  }

  if (typeof sock.getJidFromLid === 'function') {
    const resolved = await sock.getJidFromLid(rawParticipant).catch(() => null);
    if (resolved) {
      cacheLidPhone(lidNum, resolved.split('@')[0].split(':')[0]);
      return resolved;
    }
  }
  return rawParticipant;
}

async function resolveStatusPoster(sock, rawMsg) {
  const raw = rawStatusPoster(rawMsg.key);
  if (!raw) return '';
  if (!raw.endsWith('@lid')) {
    const [u, d] = raw.split('@');
    return `${u.split(':')[0]}@${d}`; // strip device suffix
  }
  try {
    return (await resolveStatusParticipant(sock, { ...rawMsg, key: { ...rawMsg.key, participant: raw } })) || raw;
  } catch (_) {
    return raw;
  }
}

function ageSeconds(raw) {
  const t = raw.messageTimestamp;
  const s = Number(t && typeof t === 'object' && t.toNumber ? t.toNumber() : t) || 0;
  return s ? Date.now() / 1000 - s : 0;
}

/* ---------------- 1. auto status view ---------------- */

async function autoStatusView(sock, rawMsg, poster) {
  if (!config.autoViewStatus) return;
  const rawPoster = rawStatusPoster(rawMsg.key);
  const viewKey = { ...rawMsg.key, remoteJid: 'status@broadcast', ...(poster ? { participant: poster } : {}) };
  try {
    await sock.readMessages([viewKey]);
  } catch (_) {
    try {
      await sock.readMessages([{ ...rawMsg.key, remoteJid: 'status@broadcast', participant: rawPoster || rawMsg.key.participant }]);
    } catch (e2) {
      log.warn('Status viewer error:', e2.message);
    }
  }
}

/* ---------------- 2. auto status react ---------------- */

async function autoStatusReact(sock, rawMsg, poster) {
  if (!config.autoStatusReact) return;
  const target = poster || rawStatusPoster(rawMsg.key);
  if (!target) return;
  if (ageSeconds(rawMsg) > 600) return; // don't react to old statuses replayed after a reconnect

  // spacing so bursts of statuses don't hit WhatsApp rate limits
  const wait = Math.max(0, config.statusReactDelayMs - (Date.now() - lastReactAt));
  if (wait) await sleep(wait);
  lastReactAt = Date.now();

  const emoji = pick(config.statusEmojis);
  const botId = sock.user && sock.user.id ? `${sock.user.id.split(':')[0]}@s.whatsapp.net` : null;
  const reactKey = { ...rawMsg.key, remoteJid: 'status@broadcast', participant: target };
  const statusJidList = [target, botId].filter(Boolean);

  try {
    await sock.sendMessage('status@broadcast', { react: { text: emoji, key: reactKey } }, { statusJidList });
  } catch (_) {
    await sock.relayMessage(
      'status@broadcast',
      { reactionMessage: { key: { ...reactKey, fromMe: false }, text: emoji } },
      { messageId: rawMsg.key.id, statusJidList }
    );
  }
  log.ok(`Reacted ${emoji} to status from ${target.split('@')[0]}`);
}

/* status entry point: view + react, deduped (upsert can fire twice for one status) */
async function handleStatus(sock, rawMsg) {
  try {
    if (!config.autoViewStatus && !config.autoStatusReact) return;
    if (!rawMsg || !rawMsg.key || rawMsg.key.fromMe) return;
    if (rawMsg.message && rawMsg.message.protocolMessage) return;

    const id = rawMsg.key.id || '';
    if (id) {
      if (seenStatus.has(id)) return;
      seenStatus.add(id);
      if (seenStatus.size > 300) seenStatus.delete(seenStatus.values().next().value);
    }

    const poster = await resolveStatusPoster(sock, rawMsg);
    await autoStatusView(sock, rawMsg, poster);
    await autoStatusReact(sock, rawMsg, poster);
  } catch (e) {
    log.warn('Auto status error:', e.message);
  }
}

/* ---------------- 3. auto channel reactions ---------------- */

async function autoChannelReact(sock, rawMsg) {
  if (!config.autoChannelReact) return;
  const key = rawMsg.key;
  if (!key || key.remoteJid !== config.newsletterJid || !key.server_id) return;
  if (ageSeconds(rawMsg) > 600) return;

  const emoji = pick(config.channelEmojis);
  try {
    await sock.newsletterReactMessage(config.newsletterJid, String(key.server_id), emoji);
    log.ok(`Channel reaction ${emoji} → message ${key.server_id}`);
  } catch (e) {
    log.warn('Channel react error:', e.message);
  }
}

/* ---------------- 4. auto follow newsletter ---------------- */

async function autoFollowNewsletter(sock) {
  if (!config.autoFollowNewsletter) return false;
  try {
    await sock.newsletterFollow(config.newsletterJid);
    log.ok('Auto-followed the official newsletter');
    return true;
  } catch (_) {
    log.info('Newsletter follow verified.'); // throws when already following
    return false;
  }
}

/* ---------------- hooks used by handler.js / bot.js ---------------- */

/** Call for every incoming message (any upsert type). */
function onMessage(sock, raw) {
  try {
    if (!raw || !raw.key) return;
    if (isStatusKey(raw.key)) handleStatus(sock, raw);
    else if (raw.key.remoteJid === config.newsletterJid) autoChannelReact(sock, raw);
  } catch (_) { /* never break message handling */ }
}

/** Statuses that arrive as updates instead of upserts. */
function onUpdate(sock, updates) {
  for (const u of updates || []) {
    try {
      if (u.key && isStatusKey(u.key) && u.update && u.update.messageStubType === 1) handleStatus(sock, { key: u.key });
    } catch (_) { /* ignore */ }
  }
}

module.exports = {
  autoStatusView, autoStatusReact, autoChannelReact, autoFollowNewsletter,
  handleStatus, resolveStatusPoster, isStatusKey, onMessage, onUpdate,
};
