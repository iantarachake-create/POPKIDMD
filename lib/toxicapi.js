'use strict';

/**
 * Misc API helpers: text-effect logos, anime pictures, AI chat, AI photo edit / HD, fake-dev canvas.
 * Ported from the Toxic-MD toxicApi (functionality only).
 */

const { ephoto360Buffer } = require('./ephoto360');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
const NB_UA = 'POPKID-MD/1.0 (WhatsApp Bot)';

async function getJson(url, { headers = {}, timeout = 60000 } = {}) {
  const res = await fetch(url, { headers: { 'User-Agent': UA, ...headers }, signal: AbortSignal.timeout(timeout) });
  const data = await res.json().catch(() => null);
  return { res, data };
}

/* ------------------------------------------------------------------ */
/* text effects / logos  (effect = ephoto360 effect page URL)         */
/* ------------------------------------------------------------------ */

const makeEffect = (effectUrl, text) => ephoto360Buffer(effectUrl, text);

/* ------------------------------------------------------------------ */
/* anime pictures (nekos.best)                                        */
/* ------------------------------------------------------------------ */

const NEKOS_BEST = new Set(['neko', 'waifu', 'husbando', 'kitsune', 'blush', 'smug', 'pat', 'hug', 'kiss', 'bite', 'happy', 'cry', 'dance', 'wave', 'poke', 'slap', 'cuddle', 'nom', 'punch', 'tickle', 'yeet', 'facepalm', 'bonk']);
const ANIME_REMAP = { maid: 'waifu', miko: 'waifu', uniform: 'waifu', shinobu: 'neko', megumin: 'waifu', oppai: 'waifu' };

async function getAnime(endpoint) {
  const ep = ANIME_REMAP[endpoint] || endpoint;
  const type = NEKOS_BEST.has(ep) ? ep : 'waifu';
  const { res, data } = await getJson(`https://nekos.best/api/v2/${type}`, { headers: { 'User-Agent': NB_UA }, timeout: 15000 });
  if (!res.ok) throw new Error(`anime fetch HTTP ${res.status}`);
  const first = data && data.results && data.results[0];
  if (!first || !first.url) throw new Error('anime fetch failed');
  return { url: first.url, name: first.anime_name || first.artist_name || '' };
}

/* ------------------------------------------------------------------ */
/* AI chat (tries three providers in turn)                            */
/* ------------------------------------------------------------------ */

async function getAI(query) {
  const q = encodeURIComponent(query);
  const attempts = [
    async () => {
      const { data } = await getJson(`https://api.nexray.eu.cc/ai/claude?text=${q}`);
      if (!data || !data.status || !data.result) throw new Error((data && data.error) || 'claude failed');
      return data.result;
    },
    async () => {
      const { data } = await getJson(`https://apiii-xrina.my.id/ai/deepseek?text=${q}`);
      const r = data && data.data && data.data.response;
      if (!data || !data.status || !r) throw new Error((data && data.message) || 'deepseek failed');
      return r;
    },
    async () => {
      const { data } = await getJson(`https://apiii-xrina.my.id/ai/blackbox-ai?text=${q}`);
      const r = data && data.data && data.data.response;
      if (!data || !data.status || !r) throw new Error((data && data.message) || 'blackbox failed');
      return r;
    },
  ];
  const errors = [];
  for (const attempt of attempts) {
    try { return String(await attempt()).trim(); } catch (e) { errors.push(e.message); }
  }
  throw new Error(`AI unavailable (${errors.join(' | ')})`);
}

/* ------------------------------------------------------------------ */
/* AI photo edit / enhance (nano-banana)                              */
/* ------------------------------------------------------------------ */

async function nanoBanana(imageUrl, prompt) {
  const { data } = await getJson(
    `https://api-faa.my.id/faa/nano-banana?url=${encodeURIComponent(imageUrl)}&prompt=${encodeURIComponent(prompt)}`,
    { timeout: 120000 }
  );
  const r = (data && (data.result || data.data)) || {};
  const out = typeof r === 'string' ? r
    : (r.url || r.image_url || r.imageUrl || r.output || (Array.isArray(r.all_outputs) ? r.all_outputs[0] : null));
  if (!data || !data.status || !out) throw new Error((data && (data.error || data.message)) || 'image edit failed');
  return out;
}

const makePhotoEdit = (imageUrl, prompt) => nanoBanana(imageUrl, prompt);
const enhanceImage = (imageUrl) => nanoBanana(imageUrl, 'enhance to HD quality, upscale and sharpen details, keep the same image');

/* ------------------------------------------------------------------ */
/* fake-dev canvas card                                               */
/* ------------------------------------------------------------------ */

async function makeCanvas(avatarUrl, title) {
  const res = await fetch(
    `https://apiii-xrina.my.id/canvas/fakedev?name=${encodeURIComponent(title || 'POPKID-MD')}&avatar=${encodeURIComponent(avatarUrl)}`,
    { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(60000) }
  );
  if (!res.ok) throw new Error(`canvas HTTP ${res.status}`);
  if ((res.headers.get('content-type') || '').includes('image')) return Buffer.from(await res.arrayBuffer());
  const d = await res.json().catch(() => null);
  const img = d && ((d.data && d.data.url) || (d.result && d.result.url) || d.url);
  if (img) {
    const ir = await fetch(img, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(30000) });
    if (ir.ok) return Buffer.from(await ir.arrayBuffer());
  }
  throw new Error((d && d.message) || 'canvas generation failed');
}

module.exports = { makeEffect, getAnime, getAI, makePhotoEdit, enhanceImage, makeCanvas };
