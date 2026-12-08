'use strict';

// Auto status view • auto status react • auto channel reactions • auto follow newsletter
// Status handling is ported from the working reference bot:
//   - listens to the raw WhatsApp "CB:status" node (fires even when the status message itself
//     never reaches messages.upsert), plus the upsert / update paths
//   - resolves @lid posters to real numbers before viewing / reacting

const fs = require('fs');
const path = require('path');
const config = require('./config');
const { log } = require('./logger');

const STATUS = 'status@broadcast';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const num = (jid) => String(jid || '').split('@')[0].split(':')[0];

const lidPhoneCache = new Map();
const seen = { cb: new Set(), upsert: new Set(), update: new Set() };
const reacted = new Set();
let lastReactAt = 0;
let lastGroupScan = 0;
let reactQueue = Promise.resolve();

function cap(set, max = 400) {
  if (set.size > max) set.delete(set.values().next().value);
}
function seenOnce(source, id) {
  if (!id) return false;
  if (seen[source].has(id)) return true;
  seen[source].add(id);
  cap(seen[source]);
  return false;
}

/* ---------------- helpers ---------------- */

const isStatusKey = (key) => !!key && (key.remoteJid === STATUS || key.remoteJidAlt === STATUS);

// Poster can arrive as participant / participantAlt / remoteJidAlt, sometimes as @lid
function rawStatusPoster(key) {
  const c = [key.participant, key.participantAlt, key.remoteJidAlt].filter((j) => j && j !== STATUS);
  return c.find((j) => !j.endsWith('@lid')) || c[0] || '';
}

function cacheLidPhone(lidNum, phoneNum) {
  if (!lidNum || !phoneNum || lidNum === phoneNum) return;
  lidPhoneCache.set(lidNum, phoneNum);
  if (lidPhoneCache.size > 5000) lidPhoneCache.delete(lidPhoneCache.keys().next().value);
}

/** Learn LID ↔ number pairs from any message key (cheap, makes later lookups instant). */
function learnLid(key) {
  try {
    for (const [a, b] of [[key.participant, key.participantAlt], [key.remoteJid, key.remoteJidAlt]]) {
      if (!a || !b) continue;
      const lid = a.endsWith('@lid') ? a : b.endsWith('@lid') ? b : null;
      const pn = a.endsWith('@s.whatsapp.net') ? a : b.endsWith('@s.whatsapp.net') ? b : null;
      if (lid && pn) cacheLidPhone(num(lid), num(pn));
    }
  } catch (_) { /* ignore */ }
}

/** @lid → real number (several resolvers, same order as the reference bot). */
async function resolveLidForStatus(sock, rawLid) {
  if (!rawLid || !rawLid.endsWith('@lid')) return rawLid;
  const lidNum = num(rawLid);

  const cached = lidPhoneCache.get(lidNum);
  if (cached) return `${cached}@s.whatsapp.net`;

  // 1) Baileys' own LID↔PN store
  const store = sock.signalRepository && sock.signalRepository.lidMapping;
  if (store && store.getPNForLID) {
    for (const v of [rawLid, `${lidNum}:0@lid`, `${lidNum}:1@lid`, `${lidNum}@s.whatsapp.net`]) {
      try {
        const pn = await store.getPNForLID(v);
        if (pn && typeof pn === 'string') {
          const n = num(pn).replace(/\D/g, '');
          if (n.length >= 7 && n !== lidNum) { cacheLidPhone(lidNum, n); return `${n}@s.whatsapp.net`; }
        }
      } catch (_) { /* next variant */ }
    }
  }

  // 2) mapping file Baileys writes into the session folder
  try {
    const file = path.join(path.resolve(config.sessionDir), `lid-mapping-${lidNum}_reverse.json`);
    if (fs.existsSync(file)) {
      const jid = JSON.parse(fs.readFileSync(file, 'utf8'));
      const n = num(String(jid)).replace(/\D/g, '');
      if (n.length >= 7 && n !== lidNum) { cacheLidPhone(lidNum, n); return `${n}@s.whatsapp.net`; }
    }
  } catch (_) { /* ignore */ }

  // 3) scan group participants (at most once a minute)
  if (Date.now() - lastGroupScan > 60 * 1000 && typeof sock.groupFetchAllParticipating === 'function') {
    lastGroupScan = Date.now();
    try {
      for (const meta of Object.values(await sock.groupFetchAllParticipating())) {
        for (const p of meta.participants || []) {
          const pLid = num(p.lid || p.id).replace(/\D/g, '');
          if (pLid !== lidNum) continue;
          const phone = String(p.phoneNumber || p.phone_number || p.pn || '').replace(/\D/g, '');
          if (phone.length >= 7) { cacheLidPhone(lidNum, phone); return `${phone}@s.whatsapp.net`; }
          const base = p.id || p.jid || '';
          if (base && !base.endsWith('@lid') && base.includes('@')) {
            const n = num(base).replace(/\D/g, '');
            if (n.length >= 7) { cacheLidPhone(lidNum, n); return `${n}@s.whatsapp.net`; }
          }
        }
      }
    } catch (e) { log.warn('LID group scan error:', e.message); }
  }

  // 4) legacy helper some Baileys builds expose
  if (typeof sock.getJidFromLid === 'function') {
    const r = await sock.getJidFromLid(rawLid).catch(() => null);
    if (r) { cacheLidPhone(lidNum, num(r)); return r; }
  }

  return rawLid; // use the LID directly
}

function ageSeconds(ts) {
  const t = Number(ts && typeof ts === 'object' && ts.toNumber ? ts.toNumber() : ts) || 0;
  return t ? Date.now() / 1000 - t : 0;
}

/* ---------------- 1 + 2. auto status view / react ---------------- */

function viewStatus(sock, id, jid) {
  if (!config.autoViewStatus) return;
  sock.readMessages([{ remoteJid: STATUS, id, participant: jid }]).catch(() => {});
}

// reactions run one at a time, spaced out, and only once per status
function likeStatus(sock, id, jid, ts) {
  if (!config.autoStatusReact || reacted.has(id)) return Promise.resolve();
  if (ageSeconds(ts) > 600) return Promise.resolve(); // old status replayed after a reconnect
  reactQueue = reactQueue.then(async () => {
    if (reacted.has(id)) return;
    const wait = Math.max(0, config.statusReactDelayMs - (Date.now() - lastReactAt));
    if (wait) await sleep(wait);
    lastReactAt = Date.now();

    const emoji = pick(config.statusEmojis);
    const botJid = sock.user && sock.user.id ? `${num(sock.user.id)}@s.whatsapp.net` : null;
    const reactKey = { remoteJid: STATUS, id, participant: jid };
    const statusJidList = [jid, botJid].filter(Boolean);
    try {
      await sock.sendMessage(STATUS, { react: { text: emoji, key: reactKey } }, { statusJidList });
    } catch (_) {
      await sock.relayMessage(STATUS, { reactionMessage: { key: { ...reactKey, fromMe: false }, text: emoji } }, { messageId: id, statusJidList });
    }
    reacted.add(id);
    cap(reacted);
    log.ok(`Reacted ${emoji} to status from ${num(jid)}`);
  }).catch((e) => log.warn('Status react error:', e.message));
  return reactQueue;
}

/** One status → view it and react to it (all paths end up here). */
async function processStatus(sock, id, rawParticipant, ts) {
  try {
    if (!id || !rawParticipant) return;
    if (!config.autoViewStatus && !config.autoStatusReact) return;
    if (sock.user && sock.user.id && num(rawParticipant) === num(sock.user.id)) return; // own status

    let poster = rawParticipant;
    let needsResolve = false;
    if (rawParticipant.endsWith('@lid')) {
      const cached = lidPhoneCache.get(num(rawParticipant));
      if (cached) poster = `${cached}@s.whatsapp.net`;
      else needsResolve = true;
    } else {
      const [u, d] = rawParticipant.split('@');
      poster = `${u.split(':')[0]}@${d}`; // strip device suffix
    }

    viewStatus(sock, id, poster);

    if (needsResolve) {
      const resolved = await resolveLidForStatus(sock, rawParticipant).catch(() => rawParticipant);
      if (resolved && resolved !== rawParticipant) {
        viewStatus(sock, id, resolved);
        poster = resolved;
      }
    }
    await likeStatus(sock, id, poster, ts);
    if (config.autoViewStatus) log.info(`Status seen from ${num(poster)}`);
  } catch (e) {
    log.warn('Auto status error:', e.message);
  }
}

/** Raw WhatsApp "status" node — arrives before decryption, so it works even if upsert never fires. */
function attachStatusListener(sock) {
  try {
    sock.ws.on('CB:status', (node) => {
      try {
        const a = (node && node.attrs) || {};
        if (a.from !== STATUS || !a.id || !a.participant) return;
        if (seenOnce('cb', a.id)) return;
        processStatus(sock, a.id, a.participant, a.t);
      } catch (_) { /* ignore */ }
    });
  } catch (e) {
    log.warn('Could not attach status listener:', e.message);
  }
}

/* ---------------- 3. auto channel reactions ---------------- */

async function autoChannelReact(sock, rawMsg) {
  if (!config.autoChannelReact) return;
  const key = rawMsg.key;
  if (!key || key.remoteJid !== config.newsletterJid || !key.server_id) return;
  if (ageSeconds(rawMsg.messageTimestamp) > 600) return;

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
    learnLid(raw.key);
    if (isStatusKey(raw.key)) {
      if (raw.key.fromMe || (raw.message && raw.message.protocolMessage)) return;
      if (seenOnce('upsert', raw.key.id)) return;
      processStatus(sock, raw.key.id, rawStatusPoster(raw.key), raw.messageTimestamp);
    } else if (raw.key.remoteJid === config.newsletterJid) {
      autoChannelReact(sock, raw);
    }
  } catch (_) { /* never break message handling */ }
}

/** Statuses that arrive as updates instead of upserts. */
function onUpdate(sock, updates) {
  for (const u of updates || []) {
    try {
      if (u.key && isStatusKey(u.key) && u.update && u.update.messageStubType === 1) {
        if (seenOnce('update', u.key.id)) continue;
        processStatus(sock, u.key.id, rawStatusPoster(u.key), 0);
      }
    } catch (_) { /* ignore */ }
  }
}

module.exports = {
  autoChannelReact, autoFollowNewsletter, attachStatusListener,
  processStatus, resolveLidForStatus, isStatusKey, onMessage, onUpdate,
};
