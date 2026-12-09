'use strict';

/**
 * ephoto360 text-effect generator.
 *   ephoto360Buffer('https://en.ephoto360.com/<effect>.html', 'my text') -> Buffer (image)
 * Uses Node's built-in fetch / FormData (Node 20+), no extra packages.
 */

const BASE = 'https://en.ephoto360.com';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

const decode = (s) => String(s)
  .replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

/** value="" of the first <input> whose name matches */
function inputValue(html, name) {
  const esc = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const tags = html.match(new RegExp(`<input\\b[^>]*name=["']${esc}["'][^>]*>`, 'gi')) || [];
  for (const tag of tags) {
    const v = tag.match(/value=(?:"([^"]*)"|'([^']*)')/i);
    if (v) return decode(v[1] !== undefined ? v[1] : v[2]);
  }
  return '';
}

function cookiesOf(res) {
  const list = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
  return list.map((c) => c.split(';')[0]).join('; ');
}

const mergeCookies = (a, b) => [a, b].filter(Boolean).join('; ');

async function ephoto360Buffer(effectUrl, text, timeout = 60000) {
  if (!/^https:\/\/(en\.)?ephoto360\.com\//.test(effectUrl)) throw new Error('invalid effect url');
  const signal = () => AbortSignal.timeout(timeout);

  // 1) open the effect page → token + server info
  const page = await fetch(effectUrl, { headers: { 'User-Agent': UA }, signal: signal() });
  if (!page.ok) throw new Error(`effect page HTTP ${page.status}`);
  const html = await page.text();
  let cookie = cookiesOf(page);

  const token = inputValue(html, 'token');
  const buildServer = inputValue(html, 'build_server');
  const buildServerId = inputValue(html, 'build_server_id');
  if (!token || !buildServer) throw new Error('could not read the effect page');

  // 2) submit the text (some effects also need a radio style → pick the first one)
  const form = new FormData();
  form.append('text[]', text);
  form.append('token', token);
  form.append('build_server', buildServer);
  form.append('build_server_id', buildServerId);
  form.append('submit', 'GO');
  const radio = inputValue(html, 'radio0[radio]');
  if (radio) form.append('radio0[radio]', radio);

  const submit = await fetch(effectUrl, {
    method: 'POST',
    headers: { 'User-Agent': UA, Cookie: cookie, Referer: effectUrl },
    body: form,
    signal: signal(),
  });
  const submitHtml = await submit.text();
  cookie = mergeCookies(cookie, cookiesOf(submit));

  const raw = inputValue(submitHtml, 'form_value_input');
  if (!raw) throw new Error('effect rejected the text');
  let values;
  try { values = JSON.parse(raw); } catch (_) { throw new Error('bad effect response'); }

  // 3) create the image
  const body = new URLSearchParams();
  for (const [k, v] of Object.entries(values)) {
    if (k === 'text') continue;
    body.append(k, Array.isArray(v) ? v.join(',') : String(v));
  }
  for (const t of [].concat(values.text || text)) body.append('text[]', t);

  const create = await fetch(`${BASE}/effect/create-image`, {
    method: 'POST',
    headers: {
      'User-Agent': UA,
      Cookie: cookie,
      Referer: effectUrl,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body,
    signal: signal(),
  });
  const data = await create.json().catch(() => null);
  if (!data || !data.success || !data.image) throw new Error((data && data.error) || 'image creation failed');

  // 4) download the finished image
  const imgUrl = /^https?:/.test(data.image) ? data.image : buildServer + data.image;
  const img = await fetch(imgUrl, { headers: { 'User-Agent': UA }, signal: signal() });
  if (!img.ok) throw new Error(`image download HTTP ${img.status}`);
  return Buffer.from(await img.arrayBuffer());
}

module.exports = { ephoto360Buffer };
