'use strict';

/**
 * Social-media downloader chains (TikTok, Instagram, Facebook, Twitter/X, Pinterest,
 * Spotify, MediaFire) + a shared sender used by the download plugins.
 *
 * Built on the helpers already in lib/ytdl.js — no extra dependencies.
 */

const {
  fetchJson, download, verifyLink, tryChain, pickLink, resolveYoutubeAudio,
} = require('./ytdl');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
const MOBILE_UA = 'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36';
const NEXRAY = 'https://api.nexray.eu.cc';

const MAX_BYTES = 100 * 1024 * 1024;   // refuse anything bigger
const DOC_ABOVE = 60 * 1024 * 1024;    // videos above this go out as documents

const unescapeUrl = (s) => String(s || '').replace(/\\u0026/g, '&').replace(/\\u002F/gi, '/').replace(/\\\//g, '/');

/* ------------------------------------------------------------------ */
/* nexray helper                                                      */
/* ------------------------------------------------------------------ */

async function nexrayGet(path, params = {}, timeout = 60000) {
  const qs = new URLSearchParams(params).toString();
  const d = await fetchJson(`${NEXRAY}${path}${qs ? `?${qs}` : ''}`, { timeout });
  return d.result;
}

/* ------------------------------------------------------------------ */
/* TikTok                                                             */
/* ------------------------------------------------------------------ */

async function tikwm(url) {
  const d = await fetchJson(`https://www.tikwm.com/api/?url=${encodeURIComponent(url)}&hd=1`, { timeout: 45000 });
  if (d.code !== 0 || !d.data) throw new Error(d.msg || 'tikwm failed');
  const v = d.data;
  const link = v.hdplay || v.play;
  if (!link) throw new Error('tikwm: no video link');
  await verifyLink(link);
  return {
    link,
    music: v.music || (v.music_info && v.music_info.play) || '',
    musicTitle: (v.music_info && v.music_info.title) || '',
    title: v.title || 'TikTok Video',
    cover: v.cover || v.origin_cover || '',
    duration: v.duration || '',
    author: (v.author && (v.author.nickname || v.author.unique_id)) || 'Unknown',
    views: v.play_count != null ? v.play_count : 'N/A',
    likes: v.digg_count != null ? v.digg_count : 'N/A',
    images: Array.isArray(v.images) ? v.images : [],
    provider: 'tikwm',
  };
}

async function tiktokScrape(url) {
  const res = await fetch(url, { headers: { 'User-Agent': MOBILE_UA, Accept: 'text/html' }, signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error(`tiktok page HTTP ${res.status}`);
  const html = await res.text();
  const m = html.match(/"playAddr":"([^"]+)"/) || html.match(/"downloadAddr":"([^"]+)"/);
  if (!m) throw new Error('tiktok scrape: no playAddr');
  const link = unescapeUrl(m[1]);
  await verifyLink(link, { Referer: 'https://www.tiktok.com/' });
  const title = html.match(/"desc":"([^"]{1,200})"/);
  const author = html.match(/"nickname":"([^"]{1,80})"/);
  const music = html.match(/"playUrl":"([^"]+)"/);
  return {
    link, music: music ? unescapeUrl(music[1]) : '', musicTitle: '',
    title: title ? title[1] : 'TikTok Video', cover: '', duration: '',
    author: author ? author[1] : 'Unknown', views: 'N/A', likes: 'N/A', images: [],
    provider: 'scrape', referer: 'https://www.tiktok.com/',
  };
}

async function nexrayTiktok(url) {
  const r = (await nexrayGet('/downloader/tiktok', { url })) || {};
  const link = pickLink(r, ['data', 'url', 'video', 'play', 'hdplay', 'download_url']);
  if (!link) throw new Error('nexray tiktok: no link');
  await verifyLink(link);
  return {
    link,
    music: (r.music_info && r.music_info.url) || r.music || '',
    musicTitle: (r.music_info && r.music_info.title) || '',
    title: r.title || 'TikTok Video', cover: r.cover || '', duration: r.duration || '',
    author: (r.author && (r.author.nickname || r.author.unique_id)) || 'Unknown',
    views: (r.stats && r.stats.views) != null ? r.stats.views : 'N/A',
    likes: (r.stats && r.stats.likes) != null ? r.stats.likes : 'N/A',
    images: [], provider: 'nexray',
  };
}

const resolveTiktok = (url) => tryChain('TikTok', [() => tikwm(url), () => tiktokScrape(url), () => nexrayTiktok(url)]);

/* ------------------------------------------------------------------ */
/* Instagram                                                          */
/* ------------------------------------------------------------------ */

function normalizeIg(d) {
  const r = d.result || {};
  const raw = r.media || r.urls || r.data || [];
  const media = (Array.isArray(raw) ? raw : [raw]).map((item) => {
    if (typeof item === 'string') return { url: item, type: /\.mp4/i.test(item) ? 'mp4' : 'jpg' };
    const u = (item && (item.url || item.download_url || item.link)) || '';
    return { url: u, type: (item && item.type === 'mp4') || /\.mp4/i.test(u) ? 'mp4' : 'jpg' };
  }).filter((x) => x.url);
  if (!media.length) throw new Error('instagram: no media');
  return {
    media, title: r.title || r.caption || 'Instagram Post',
    username: r.username || r.author || 'unknown', likes: r.likes, comment: r.comment || r.comments,
  };
}

const resolveInstagram = (url) => tryChain('Instagram', [
  async () => normalizeIg(await fetchJson(`${NEXRAY}/downloader/instagram?url=${encodeURIComponent(url)}`, { timeout: 60000 })),
  async () => normalizeIg(await fetchJson(`${NEXRAY}/downloader/v2/instagram?url=${encodeURIComponent(url)}`, { timeout: 60000 })),
]);

/* ------------------------------------------------------------------ */
/* Facebook                                                           */
/* ------------------------------------------------------------------ */

async function resolveFacebook(url) {
  const r = (await nexrayGet('/downloader/facebook', { url })) || {};
  const list = Array.isArray(r.download_url) ? r.download_url : Array.isArray(r.media) ? r.media : [];
  let link = pickLink(r, ['url', 'video', 'download_url', 'hd', 'sd']);
  if (!link && list.length) {
    const q = (x) => String(x.quality || x.resolusi || '');
    const best = [...list].sort((a, b) => q(b).localeCompare(q(a)))[0];
    link = best && (best.url || best.download_url);
  }
  if (!link) throw new Error('facebook: no video link');
  await verifyLink(link);
  return { link, title: r.title || 'Facebook Video', duration: r.duration || '', provider: 'nexray' };
}

/* ------------------------------------------------------------------ */
/* Twitter / X                                                        */
/* ------------------------------------------------------------------ */

async function resolveTwitter(url) {
  const r = (await nexrayGet('/downloader/twitter', { url })) || {};
  const list = Array.isArray(r.download_url) ? r.download_url : [];
  const best = list.find((u) => /mp4/i.test(String(u.type || u.name || ''))) || list[0];
  const link = (best && (best.url || best.download_url)) || pickLink(r, ['url', 'video']);
  if (!link) throw new Error('twitter: no video link');
  await verifyLink(link);
  return { link, title: r.title || 'Twitter/X Video', duration: r.duration || '', quality: (best && (best.resolusi || best.name)) || 'HD', provider: 'nexray' };
}

/* ------------------------------------------------------------------ */
/* Pinterest                                                          */
/* ------------------------------------------------------------------ */

async function resolvePinterestSearch(query) {
  const list = (await nexrayGet('/search/pinterest', { q: query }, 45000)) || [];
  const out = (Array.isArray(list) ? list : []).map((item) => {
    if (typeof item === 'string') return { image: item, pin: '' };
    return {
      image: item.images_url || item.image || item.thumbnail || item.url || item.media || '',
      pin: item.pin || item.link || '',
      title: item.grid_title || item.title || item.description || '',
    };
  }).filter((x) => x.image && /^https?:\/\//i.test(x.image));
  if (!out.length) throw new Error('pinterest search: no results');
  return out;
}

async function pinterestScrape(url) {
  const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'text/html' }, signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error(`pinterest page HTTP ${res.status}`);
  const html = await res.text();
  const pick = (re) => { const m = html.match(re); return m ? m[1] : ''; };
  let video = pick(/<meta property="og:video" content="([^"]+)"/) || pick(/"videoUrl":"([^"]+)"/);
  let image = pick(/<meta property="og:image" content="([^"]+)"/);
  if (!video) {
    const vm = html.match(/https:\\?\/\\?\/v\.pinimg\.com\\?\/videos\\?\/[^"\\]+\.mp4/);
    if (vm) video = vm[0].replace(/\\\//g, '/');
  }
  if (!image) {
    const im = html.match(/https:\/\/i\.pinimg\.com\/originals\/[^\s"')\\]+/);
    if (im) image = im[0];
  }
  if (!video && !image) throw new Error('pinterest scrape: no media');
  return { video, image, title: pick(/<meta property="og:title" content="([^"]+)"/) || 'Pinterest', provider: 'scrape' };
}

const resolvePinterestPin = (url) => tryChain('Pinterest pin', [
  async () => {
    const r = (await nexrayGet('/downloader/pinterest', { url }, 45000)) || {};
    const video = pickLink(r, ['video', 'video_url', 'download_url']);
    const image = pickLink(r, ['image', 'thumbnail', 'url']);
    if (!video && !image) throw new Error('nexray pinterest: no media');
    return { video: video || '', image: image || '', title: r.title || r.description || 'Pinterest', provider: 'nexray' };
  },
  () => pinterestScrape(url),
]);

/* ------------------------------------------------------------------ */
/* Spotify                                                            */
/* ------------------------------------------------------------------ */

async function spotidownSpotify(input) {
  const jar = new Map();
  const keep = (res) => {
    const sc = (res.headers.getSetCookie && res.headers.getSetCookie()) || res.headers.get('set-cookie');
    if (!sc) return;
    for (const c of (typeof sc === 'string' ? [sc] : sc)) {
      const p = c.split(';')[0].split('=');
      if (p.length >= 2) jar.set(p[0].trim(), p.slice(1).join('=').trim());
    }
  };
  const cookie = () => [...jar.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
  const base = { 'User-Agent': UA, Origin: 'https://spotidown.app', Referer: 'https://spotidown.app/', 'X-Requested-With': 'XMLHttpRequest' };
  const post = (u, body) => fetch(u, {
    method: 'POST',
    headers: { ...base, Cookie: cookie(), 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8', Accept: 'application/json, text/javascript, */*; q=0.01' },
    body: new URLSearchParams(body).toString(),
    signal: AbortSignal.timeout(30000),
  });

  keep(await fetch('https://spotidown.app/', { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(20000) }));
  const action = await post('https://spotidown.app/action', { url: input, 'g-recaptcha-response': '' });
  keep(action);
  const aj = await action.json().catch(() => null);
  if (!aj || !aj.data) throw new Error('spotidown: no results');

  const form = ([...aj.data.matchAll(/<form[^>]*name=["']submitspurl["'][^>]*>([\s\S]*?)<\/form>/gi)][0] || [])[1] || '';
  const field = (n) => (form.match(new RegExp(`name="${n}"\\s+value=['"]([^'"]+)['"]`, 'i')) || [])[1];
  const data = field('data');
  const token = field('token');
  const b64 = field('base');
  if (!data || !token) throw new Error('spotidown: no download form');

  let meta = {};
  try { meta = JSON.parse(Buffer.from(data, 'base64').toString('utf-8')); } catch (_) { /* optional */ }

  const track = await post('https://spotidown.app/action/track', { data, base: b64 || input, token });
  const tj = await track.json().catch(() => null);
  const links = tj && tj.data ? [...tj.data.matchAll(/href="(https:\/\/rapid\.spotidown\.app\/[^"]+)"/gi)].map((x) => x[1]) : [];
  if (!links[0]) throw new Error('spotidown: no mp3 link');
  await verifyLink(links[0]);
  return { link: links[0], title: meta.name || 'Spotify Track', artist: meta.artist || '', thumbnail: meta.cover || '', provider: 'spotidown' };
}

async function resolveSpotify(input) {
  const text = String(input || '').trim();
  const isUrl = /open\.spotify\.com/i.test(text);
  return tryChain('Spotify', [
    async () => {
      let trackUrl = text;
      let title = '';
      let artist = '';
      if (!isUrl) {
        const s = await nexrayGet('/search/spotify', { q: text }, 45000);
        const first = Array.isArray(s) ? s[0] : null;
        if (!first) throw new Error('spotify search: no results');
        trackUrl = first.url || first.link || '';
        title = first.title || '';
        artist = first.artist || '';
        if (!trackUrl) throw new Error('spotify search: no track url');
      }
      const r = (await nexrayGet('/downloader/spotify', { url: trackUrl })) || {};
      const link = pickLink(r, ['download', 'download_url', 'url', 'audio', 'link']);
      if (!link) throw new Error('spotify dl: no link');
      await verifyLink(link);
      return { link, title: r.title || title || 'Spotify Track', artist: r.artist || artist || '', thumbnail: r.thumbnail || r.cover || '', provider: 'nexray' };
    },
    () => spotidownSpotify(text),
    async () => {
      let q = text;
      if (isUrl) {
        const s = await nexrayGet('/search/spotify', { q: text }, 45000).catch(() => null);
        const first = Array.isArray(s) ? s[0] : null;
        if (first && first.title) q = `${first.artist || ''} ${first.title}`.trim();
      }
      return { ...(await resolveYoutubeAudio(q)), artist: '', provider: 'youtube-fallback' };
    },
  ]);
}

/* ------------------------------------------------------------------ */
/* MediaFire                                                          */
/* ------------------------------------------------------------------ */

async function resolveMediafire(url) {
  const r = (await nexrayGet('/downloader/mediafire', { url })) || {};
  const link = pickLink(r, ['url', 'download_url', 'download', 'link']);
  if (!link) throw new Error('mediafire: no link');
  return { link, name: r.name || r.filename || r.title || 'file', size: r.size || r.filesize || '', provider: 'nexray' };
}

/* ------------------------------------------------------------------ */
/* shared helpers for the plugins                                     */
/* ------------------------------------------------------------------ */

/** First http(s) link found in the command text or the quoted message. */
function urlFrom(m, hostRe) {
  const hay = `${m.text || ''} ${(m.quoted && m.quoted.body) || ''}`;
  const all = hay.match(/https?:\/\/[^\s<>"']+/gi) || [];
  return all.find((u) => !hostRe || hostRe.test(u)) || '';
}

const safeName = (s, fallback = 'file') =>
  String(s || fallback).replace(/[\\/:*?"<>|\n\r]+/g, ' ').trim().slice(0, 80) || fallback;

const MIME = {
  mp4: 'video/mp4', mp3: 'audio/mpeg', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png',
  webp: 'image/webp', gif: 'image/gif', pdf: 'application/pdf', zip: 'application/zip',
  apk: 'application/vnd.android.package-archive', txt: 'text/plain',
};
const mimeFor = (name) => MIME[(String(name).split('.').pop() || '').toLowerCase()] || 'application/octet-stream';

/**
 * Download `link` and send it to the chat.
 * kind: 'video' | 'image' | 'audio' | 'document'
 */
async function sendMedia(sock, m, { link, kind, caption = '', fileName = '', referer = '', buffer = null, maxBytes = MAX_BYTES }) {
  const headers = referer ? { Referer: referer } : {};
  const buf = buffer || await download(link, { headers, minBytes: 1 });
  if (buf.length > maxBytes) throw new Error(`file is too large for WhatsApp (${(buf.length / 1048576).toFixed(0)} MB)`);

  const opts = { quoted: m.raw };
  if (kind === 'video') {
    if (buf.length > DOC_ABOVE) {
      return sock.sendMessage(m.chat, { document: buf, mimetype: 'video/mp4', fileName: fileName || 'video.mp4', caption }, opts);
    }
    return sock.sendMessage(m.chat, { video: buf, mimetype: 'video/mp4', caption }, opts);
  }
  if (kind === 'image') return sock.sendMessage(m.chat, { image: buf, caption }, opts);
  if (kind === 'audio') {
    return sock.sendMessage(m.chat, { audio: buf, mimetype: 'audio/mpeg', fileName: fileName || 'audio.mp3' }, opts);
  }
  return sock.sendMessage(m.chat, { document: buf, mimetype: mimeFor(fileName), fileName: fileName || 'file', caption }, opts);
}

const compact = (n) => (typeof n === 'number' ? new Intl.NumberFormat('en', { notation: 'compact' }).format(n) : String(n));

module.exports = {
  resolveTiktok, resolveInstagram, resolveFacebook, resolveTwitter,
  resolvePinterestSearch, resolvePinterestPin, resolveSpotify, resolveMediafire,
  urlFrom, sendMedia, safeName, mimeFor, compact,
};
