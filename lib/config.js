'use strict';

try { require('dotenv').config(); } catch (_) { /* dotenv optional */ }

const digits = (s) => String(s || '').replace(/\D/g, '');
const bool = (v, d = false) => {
  if (v === undefined || v === null || v === '') return d;
  return ['1', 'true', 'yes', 'on'].includes(String(v).trim().toLowerCase());
};

function parsePrefixes(raw) {
  if (raw === undefined || raw === null) return ['.'];
  const v = String(raw).trim();
  if (!v) return ['.'];
  if (['none', 'empty', 'noprefix'].includes(v.toLowerCase())) return [''];
  const list = v.split(',').map((p) => p.trim()).filter(Boolean);
  return list.length ? list : ['.'];
}

const env = process.env;

const config = {
  botName: env.BOT_NAME || 'POPKID MD',
  sessionId: env.SESSION_ID || '',
  owners: String(env.OWNER_NUMBER || '').split(',').map(digits).filter(Boolean),
  prefixes: parsePrefixes(env.PREFIX),
  mode: String(env.MODE || 'public').toLowerCase() === 'private' ? 'private' : 'public',
  timezone: env.TIMEZONE || env.TZ || 'Africa/Nairobi',
  port: parseInt(env.PORT, 10) || 3000,
  sessionDir: env.SESSION_DIR || 'session',
  autoRead: bool(env.AUTO_READ),
  autoViewStatus: bool(env.AUTO_VIEW_STATUS, true),
  alwaysOnline: bool(env.ALWAYS_ONLINE),
    // anti-delete (can be overridden at runtime with .antidelete — saved in data/antidelete.json)
  antiDelete: bool(env.ANTIDELETE),
  antiDeleteDest: String(env.ANTIDELETE_DEST || 'owner').toLowerCase() === 'chat' ? 'chat' : 'owner',
    // presence: only one mode at a time (none | typing | recording | both) — change with .autotyping etc.
  presenceMode: bool(env.AUTO_RECORD_TYPING) ? 'both' : bool(env.AUTO_RECORDING) ? 'recording' : bool(env.AUTO_TYPING) ? 'typing' : 'none',
  // auto status / channel features
  autoStatusReact: bool(env.AUTO_STATUS_REACT, true),
  autoChannelReact: bool(env.AUTO_CHANNEL_REACT, true),
  autoFollowNewsletter: bool(env.AUTO_FOLLOW_NEWSLETTER, true),
  newsletterJid: env.NEWSLETTER_JID || '120363426692424154@newsletter',
  statusEmojis: String(env.STATUS_EMOJIS || '❤️,🩶,🔥,🤍,♦️,🎉,💚,💯,✨,☢️,😍,🎊').split(',').map((s) => s.trim()).filter(Boolean),
  channelEmojis: String(env.CHANNEL_EMOJIS || '❤️,💛,👍,💜,😮,🤍,💙,🔥,💯,⚡').split(',').map((s) => s.trim()).filter(Boolean),
  statusReactDelayMs: parseInt(env.STATUS_REACT_DELAY_MS, 10) || 2000,
  sessionPrefix: 'POPKID-MD',
  appUrl: (
    env.APP_URL ||
    env.RENDER_EXTERNAL_URL ||
    (env.RAILWAY_PUBLIC_DOMAIN ? `https://${env.RAILWAY_PUBLIC_DOMAIN}` : '') ||
    (env.HEROKU_APP_NAME ? `https://${env.HEROKU_APP_NAME}.herokuapp.com` : '')
  ).replace(/\/+$/, ''),
};

module.exports = config;
