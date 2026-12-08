'use strict';

/**
 * Generic ephoto360.com text-effect generator.
 *   ephoto360Buffer(effectPageUrl, text) -> Buffer (PNG/JPG)
 *
 * Flow (same as the website): open the effect page → read its hidden form fields →
 * submit the text → read the generated form values → call /effect/create-image.
 */

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

const BROWSER = {
  'User-Agent': UA,
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
  'Accept-Language': 'en-US,en;q=0.9',
  'Upgrade-Insecure-Requests': '1',
  'Sec-Fetch-Dest': 'document',
  'Sec-Fetch-Mode': 'navigate',
  'Sec-Fetch-Site': 'none',
};

const attr = (html, name) => {
  const tag = html.match(new RegExp(`<input[^>]*name=["']${name}["'][^>]*>`, 'i'));
  const v = tag && tag[0].match(/value=["']([^"']*)["']/i);
  return v ? v[1] : '';
};

function cookiesFrom(res) {
  const raw = (res.headers.getSetCookie && res.headers.getSetCookie()) || [];
  return raw.map((c) => c.split(';')[0]).join('; ');
}

async function ephoto360Image(pageUrl, text) {
  if (!/^https:\/\/([a-z]+\.)?ephoto360\.com\//i.test(pageUrl)) throw new Error('not an ephoto360 effect link');
  if (pageUrl.includes('...') || !/\.html($|\?)/i.test(pageUrl)) {
    throw new Error('that link is incomplete — copy the full effect page link (it ends with .html)');
  }
  const origin = new URL(pageUrl).origin;

  // 1. effect page
  const page = await fetch(pageUrl, { headers: BROWSER, signal: AbortSignal.timeout(30000) });
  if (page.status === 403 || page.status === 503) {
    throw new Error(`ephoto360 blocked this server (HTTP ${page.status}) — try again later or from a different host`);
  }
  if (page.status === 404) throw new Error('effect page not found — check the link');
  if (!page.ok) throw new Error(`effect page HTTP ${page.status}`);
  const cookie = cookiesFrom(page);
  const html = await page.text();
  const token = attr(html, 'token');
  const buildServer = attr(html, 'build_server');
  const buildServerId = attr(html, 'build_server_id');
  if (!token) throw new Error('effect page changed (no token)');

  // 2. submit the text
  const form = new FormData();
  form.append('text[]', text);
  form.append('submit', 'GO');
  form.append('token', token);
  form.append('build_server', buildServer);
  form.append('build_server_id', buildServerId);
  const sub = await fetch(pageUrl, {
    method: 'POST',
    headers: { ...BROWSER, 'Sec-Fetch-Site': 'same-origin', Cookie: cookie, Origin: origin, Referer: pageUrl },
    body: form,
    signal: AbortSignal.timeout(45000),
  });
  if (!sub.ok) throw new Error(`submit HTTP ${sub.status}`);
  const subHtml = await sub.text();

  const tag = (subHtml.match(/<input[^>]*(?:name|id)=["']form_value_input["'][^>]*>/i) || [])[0] || '';
  const raw = (tag.match(/value='([^']*)'/i) || tag.match(/value="([^"]*)"/i) || [])[1];
  if (!raw) throw new Error('effect did not accept the text');
  let values;
  try {
    values = JSON.parse(raw.replace(/&quot;/g, '"').replace(/&amp;/g, '&'));
  } catch (_) { throw new Error('could not read the effect form'); }
  values['text[]'] = values.text;
  delete values.text;

  // 3. render
  const body = new URLSearchParams();
  for (const [k, v] of Object.entries(values)) {
    if (Array.isArray(v)) v.forEach((x) => body.append(k, x)); else body.append(k, v);
  }
  const made = await fetch(`${origin}/effect/create-image`, {
    method: 'POST',
    headers: { 'User-Agent': UA, Cookie: cookie, Origin: origin, Referer: pageUrl, 'Content-Type': 'application/x-www-form-urlencoded', 'X-Requested-With': 'XMLHttpRequest' },
    body,
    signal: AbortSignal.timeout(60000),
  });
  const data = await made.json().catch(() => null);
  if (!data || !data.image) throw new Error((data && (data.error || data.message)) || 'render failed');
  return (data.build_server || buildServer || '') + data.image;
}

async function ephoto360Buffer(pageUrl, text) {
  const url = await ephoto360Image(pageUrl, text);
  const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(60000) });
  if (!res.ok) throw new Error(`image HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length < 2000) throw new Error('generated image is empty');
  return buf;
}

module.exports = { ephoto360Image, ephoto360Buffer };
