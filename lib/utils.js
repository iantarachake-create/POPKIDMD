'use strict';

const config = require('./config');

const jidNum = (jid) => String(jid || '').split('@')[0].split(':')[0];

function normJid(jid) {
  if (!jid || typeof jid !== 'string') return jid;
  const [user, server] = jid.split('@');
  if (!server) return jid;
  return `${user.split(':')[0]}@${server}`;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function runtime(seconds) {
  seconds = Math.floor(seconds);
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  return [d && `${d}d`, h && `${h}h`, m && `${m}m`, `${s}s`].filter(Boolean).join(' ');
}

function formatBytes(bytes) {
  if (!bytes) return '0 B';
  const u = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(u.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  return `${(bytes / 1024 ** i).toFixed(i ? 1 : 0)} ${u[i]}`;
}

function localTime(date = new Date()) {
  try {
    return date.toLocaleString('en-GB', { timeZone: config.timezone, hour12: false });
  } catch (_) {
    return date.toISOString();
  }
}

const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

module.exports = { jidNum, normJid, sleep, runtime, formatBytes, localTime, pick };
