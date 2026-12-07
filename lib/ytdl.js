'use strict';

// YouTube audio + video resolver for the play and video commands (CommonJS, no extra dependencies required).
// Optional: `npm i yt-search` enables extra search fallbacks.

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
const NEXRAY = 'https://api.nexray.eu.cc';
const ELLYTUBE_KEY = process.env.ELLYTUBE_API_KEY || 'Agustus2026';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function fetchJson(url, { headers = {}, timeout = 45000 } = {}) {
  const attempt = async () => {
    const res = await fetch(url, {
      headers: { 'User-Agent': UA, Accept: 'application/json', ...headers },
      signal: AbortSignal.timeout(timeout),
    });
    const text = await res.text();
    let data;
    try { data = JSON.parse(text); } catch { throw new Error(`invalid JSON (HTTP ${res.status})`); }
    if (!res.ok || data?.status === false) throw new Error(data?.error || data?.message || `HTTP ${res.status}`);
    return data;
  };
  try {
    return await attempt();
  } catch (e) {
    if (/HTTP (403|429|503)/.test(String(e.message))) { await wait(2000); return attempt(); }
    throw e;
  }
}

async function download(url, { headers = {}, timeout = 120000, minBytes = 10000 } = {}) {
  const res = await fetch(url, {
    headers: { 'User-Agent': UA, Accept: '*/*', ...headers },
    signal: AbortSignal.timeout(timeout),
  });
  if (!res.ok) throw new Error(`download HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  const head = buf.subarray(0, 64).toString('utf8').toLowerCase();
  if (head.includes('<!doctype') || head.includes('<html')) throw new Error('download returned HTML, not media');
  if (buf.length < minBytes) throw new Error(`media too small (${buf.length} bytes)`);
  return buf;
}

async function verifyLink(link, headers = {}) {
  if (!link || !/^https?:\/\//i.test(link)) throw new Error('no link');
  const res = await fetch(link, {
    headers: { 'User-Agent': UA, Accept: '*/*', Range: 'bytes=0-65535', ...headers },
    signal: AbortSignal.timeout(30000),
  });
  if (!res.ok && res.status !== 206) throw new Error(`link HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  const head = buf.subarray(0, 64).toString('utf8').toLowerCase();
  if (head.includes('<!doctype') || head.includes('<html')) throw new Error('link returned HTML, not media');
  if (buf.length < 1000) throw new Error('link media too small');
  return true;
}

async function tryChain(label, attempts) {
  const errors = [];
  for (const attempt of attempts) {
    try {
      const out = await attempt();
      if (out) return out;
      errors.push('empty result');
    } catch (e) {
      errors.push(e.message || String(e));
    }
  }
  throw new Error(`${label}: ${errors.join(' | ')}`);
}

function pickLink(obj, keys) {
  if (!obj || typeof obj !== 'object') return null;
  for (const k of keys) {
    const v = obj[k];
    if (typeof v === 'string' && /^https?:\/\//i.test(v)) return v;
  }
  return null;
}

function extractYtId(url) {
  const m = String(url || '').match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|shorts\/|embed\/|v\/|live\/))([A-Za-z0-9_-]{11})/);
  return m ? m[1] : null;
}

const isYoutubeUrl = (t) => /(?:https?:\/\/)?(?:youtu\.be\/|(?:www\.|m\.)?youtube\.com\/)/i.test(String(t || ''));

function getYts() {
  try { return require('yt-search'); } catch { return null; }
}

async function searchFirst(query) {
  const yts = getYts();
  if (!yts) throw new Error('yt-search not installed');
  const res = await yts(query);
  const v = res && res.videos && res.videos[0];
  if (!v || !v.url) throw new Error('no YouTube search results');
  return v;
}

/* ---------------- audio providers ---------------- */

async function nexrayYtmp3(url) {
  const d = await fetchJson(`${NEXRAY}/downloader/ytmp3?url=${encodeURIComponent(url)}`, { timeout: 60000 });
  const r = d.result || {};
  const link = pickLink(r, ['url', 'download_url', 'download', 'link']);
  if (!link) throw new Error('nexray ytmp3: no link');
  await verifyLink(link);
  return { link, title: r.title || 'YouTube Audio', duration: r.duration || '', thumbnail: r.thumbnail || '', channel: r.channel || r.author || '', provider: 'nexray' };
}

async function nexrayYtplay(query) {
  const d = await fetchJson(`${NEXRAY}/downloader/ytplay?q=${encodeURIComponent(query)}`, { timeout: 60000 });
  const r = d.result || {};
  const link = pickLink(r, ['download_url', 'url', 'download', 'link']);
  if (!link) throw new Error('nexray ytplay: no link');
  await verifyLink(link);
  return { link, title: r.title || query, duration: r.duration || '', thumbnail: r.thumbnail || '', channel: r.channel || '', videoUrl: r.url || '', provider: 'nexray-play' };
}

async function faaYtmp3(url) {
  const d = await fetchJson(`https://api-faa.my.id/faa/ytmp3?url=${encodeURIComponent(url)}`, { timeout: 60000 });
  const r = d.result || {};
  const link = pickLink(r, ['mp3', 'url', 'download_url', 'download']);
  if (!link) throw new Error('faa ytmp3: no link');
  await verifyLink(link);
  return { link, title: r.title || 'YouTube Audio', duration: r.duration || '', thumbnail: r.thumbnail || '', channel: r.author || '', provider: 'faa' };
}

async function faaYtplay(query) {
  const d = await fetchJson(`https://api-faa.my.id/faa/ytplay?query=${encodeURIComponent(query)}`, { timeout: 60000 });
  const r = d.result || {};
  const link = pickLink(r, ['mp3', 'download_url', 'download', 'url']);
  if (!link) throw new Error('faa ytplay: no link');
  if (isYoutubeUrl(link)) {
    const media = await faaYtmp3(link);
    media.title = r.title || media.title;
    media.thumbnail = r.thumbnail || media.thumbnail;
    media.channel = r.author || media.channel;
    media.videoUrl = link;
    return media;
  }
  await verifyLink(link);
  return { link, title: r.title || query, duration: r.duration_timestamp || r.duration || '', thumbnail: r.thumbnail || '', channel: r.author || '', videoUrl: r.url || '', provider: 'faa-play' };
}

async function ellytube(url, type = 'audio', quality = '320kbps') {
  const params = new URLSearchParams({ url, type, quality, apikey: ELLYTUBE_KEY });
  const d = await fetchJson(`https://ellytube.web.id/api/v1/youtube/download?${params}`, { timeout: 60000 });
  const r = d.result || d.data || {};
  const link = pickLink(r, ['download', 'downloadUrl', 'url', 'link', 'cdn', 'media']);
  if (!link) throw new Error('ellytube: no link');
  await verifyLink(link, { Referer: 'https://ellytube.web.id/' });
  return { link, title: r.title || 'YouTube', duration: r.duration || '', thumbnail: r.thumbnail || '', channel: r.author || r.channel || '', provider: 'ellytube', referer: 'https://ellytube.web.id/' };
}

async function notubeAudio(url) {
  const id = extractYtId(url);
  const target = id ? `https://www.youtube.com/watch?v=${id}` : url;
  const H = { 'content-type': 'application/x-www-form-urlencoded', origin: 'https://notube.net', referer: 'https://notube.net/', 'user-agent': UA };

  let server = null;
  for (let s = 40; s <= 47; s++) {
    try {
      const r = await fetch(`https://s${s}.notube.net/weight.php`, { headers: H, signal: AbortSignal.timeout(4000) });
      if (r.ok) { server = s; break; }
    } catch { /* try next */ }
  }
  if (!server) throw new Error('notube: no server up');
  const base = `https://s${server}.notube.net`;

  const w = await fetch(`${base}/recover_weight.php`, {
    method: 'POST', headers: H,
    body: new URLSearchParams({ url: target, format: 'mp3', lang: 'id', subscribed: 'false' }).toString(),
    signal: AbortSignal.timeout(20000),
  });
  const wd = await w.json().catch(() => null);
  if (wd?.VevoUSA === '1' || wd?.VevoUSA === 1) throw new Error('notube: Vevo/region-locked');
  if (wd?.VideoDuration === '1' || wd?.VideoDuration === 1) throw new Error('notube: video too long');
  if (!wd?.token) throw new Error('notube: no token');

  const f = await fetch(`${base}/recover_file.php`, {
    method: 'POST', headers: H,
    body: new URLSearchParams({ url: target, format: 'mp3', name_mp4: wd.name_mp4 || '', lang: 'id', token: wd.token, subscribed: 'false', playlist: 'false', adblock: 'false' }).toString(),
    signal: AbortSignal.timeout(30000),
  });
  const fd = await f.json().catch(() => null);
  if (fd?.retour !== 'OK' || !fd?.token) throw new Error('notube: convert failed');

  const page = await fetch(`https://notube.net/id/download?token=${fd.token}`, {
    headers: { referer: 'https://notube.net/', 'user-agent': UA },
    signal: AbortSignal.timeout(20000),
  });
  const html = await page.text();
  const tag = html.match(/<a[^>]*downloadButton[^>]*>/i)?.[0] || '';
  const link = tag.match(/href="([^"]+)"/i)?.[1] || '';
  if (!link) throw new Error('notube: no download link');
  await verifyLink(link);
  let title = 'YouTube Audio';
  try { title = decodeURIComponent((wd.titre_mp4 || '').replace(/\+/g, ' ')).trim() || title; } catch { /* keep default */ }
  return { link, title, provider: 'notube' };
}

/* ---------------- video providers ---------------- */

async function nexrayYtmp4(url) {
  const d = await fetchJson(`${NEXRAY}/downloader/ytmp4?url=${encodeURIComponent(url)}`, { timeout: 90000 });
  const r = d.result || {};
  const link = pickLink(r, ['url', 'download_url', 'download', 'link']);
  if (!link) throw new Error('nexray ytmp4: no link');
  await verifyLink(link);
  return { link, title: r.title || 'YouTube Video', duration: r.duration || '', thumbnail: r.thumbnail || '', provider: 'nexray' };
}

async function faaYtmp4(url) {
  const d = await fetchJson(`https://api-faa.my.id/faa/ytmp4?url=${encodeURIComponent(url)}`, { timeout: 60000 });
  const r = d.result || {};
  const link = pickLink(r, ['download_url', 'mp4', 'url', 'download']);
  if (!link) throw new Error('faa ytmp4: no link');
  await verifyLink(link);
  return { link, title: r.title || 'YouTube Video', duration: r.duration || '', thumbnail: r.thumbnail || '', provider: 'faa' };
}

/** Turn a search query into a YouTube video URL (yt-search if installed, otherwise the play APIs). */
async function findVideoUrl(query) {
  try {
    const v = await searchFirst(query);
    return { url: v.url, title: v.title, thumbnail: v.thumbnail, duration: v.timestamp, channel: v.author && v.author.name };
  } catch { /* fall through to API search */ }
  const a = await tryChain('YouTube search', [() => nexrayYtplay(query), () => faaYtplay(query)]);
  if (!a.videoUrl || !isYoutubeUrl(a.videoUrl)) throw new Error('could not find a video for that search');
  return { url: a.videoUrl, title: a.title, thumbnail: a.thumbnail, duration: a.duration, channel: a.channel };
}

/* ---------------- public API ---------------- */

/** Accepts a YouTube URL or a search query. Returns { link, title, thumbnail, duration, channel, videoUrl, referer?, provider } */
async function resolveYoutubeAudio(input) {
  const text = String(input || '').trim();

  if (isYoutubeUrl(text)) {
    const id = extractYtId(text);
    const url = id ? `https://youtube.com/watch?v=${id}` : text;
    return tryChain('YouTube audio', [
      () => nexrayYtmp3(url),
      () => faaYtmp3(url),
      () => ellytube(url, 'audio'),
      () => nexrayYtplay(url),
      () => notubeAudio(url),
    ]);
  }

  return tryChain('YouTube audio', [
    () => nexrayYtplay(text),
    () => faaYtplay(text),
    async () => {
      const v = await searchFirst(text);
      const media = await nexrayYtmp3(v.url);
      media.title = media.title || v.title;
      media.thumbnail = media.thumbnail || v.thumbnail;
      media.videoUrl = v.url;
      return media;
    },
    async () => {
      const v = await searchFirst(text);
      const media = await notubeAudio(v.url);
      media.thumbnail = v.thumbnail;
      media.duration = v.timestamp;
      media.channel = v.author && v.author.name;
      media.videoUrl = v.url;
      return media;
    },
  ]);
}

/** Accepts a YouTube URL or a search query. Returns { link, title, thumbnail, duration, channel, videoUrl, referer?, provider } */
async function resolveYoutubeVideo(input, quality = '720') {
  const text = String(input || '').trim();
  let info = null;
  let url = text;

  if (isYoutubeUrl(text)) {
    const id = extractYtId(text);
    if (id) url = `https://youtube.com/watch?v=${id}`;
  } else {
    info = await findVideoUrl(text);
    url = info.url;
  }

  const media = await tryChain('YouTube video', [
    () => nexrayYtmp4(url),
    () => faaYtmp4(url),
    () => ellytube(url, 'video', quality),
  ]);

  if (info) {
    media.title = info.title || media.title;
    media.thumbnail = info.thumbnail || media.thumbnail;
    media.duration = info.duration || media.duration;
    media.channel = info.channel || media.channel;
  }
  media.videoUrl = url;
  return media;
}

/** Download the resolved media into a Buffer (sends the right Referer when needed). */
function mediaBuffer(media) {
  if (media.buffer) return Promise.resolve(media.buffer);
  return download(media.link, { headers: media.referer ? { Referer: media.referer } : {} });
}

module.exports = { resolveYoutubeAudio, resolveYoutubeVideo, mediaBuffer, isYoutubeUrl, extractYtId, fetchJson, download, verifyLink, tryChain, pickLink };
