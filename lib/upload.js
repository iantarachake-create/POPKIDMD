'use strict';

/** Upload an image buffer to a free host and return a public URL (needed by the image-edit APIs). */

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

async function catbox(buffer, name) {
  const form = new FormData();
  form.append('reqtype', 'fileupload');
  form.append('fileToUpload', new Blob([buffer]), name);
  const res = await fetch('https://catbox.moe/user/api.php', { method: 'POST', body: form, headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(60000) });
  const text = (await res.text()).trim();
  if (!res.ok || !/^https?:\/\//i.test(text)) throw new Error(`catbox: ${text.slice(0, 80) || res.status}`);
  return text;
}

async function uguu(buffer, name) {
  const form = new FormData();
  form.append('files[]', new Blob([buffer]), name);
  const res = await fetch('https://uguu.se/upload', { method: 'POST', body: form, headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(60000) });
  const data = await res.json().catch(() => null);
  const url = data && data.files && data.files[0] && data.files[0].url;
  if (!url) throw new Error('uguu: no url');
  return url;
}

async function uploadImage(buffer, name = 'image.jpg') {
  const errors = [];
  for (const host of [catbox, uguu]) {
    try { return await host(buffer, name); } catch (e) { errors.push(e.message); }
  }
  throw new Error(`upload failed (${errors.join(' | ')})`);
}

/** Image buffer from the command message itself or the message it replies to. */
async function imageFromMessage(sock, m) {
  const own = m.type === 'imageMessage' ? { key: m.key, message: m.message } : null;
  const quoted = m.quoted && m.quoted.type === 'imageMessage' ? { key: m.quoted.key, message: m.quoted.message } : null;
  const source = quoted || own;
  if (!source) return null;
  const { loadBaileys } = require('./baileys');
  const { downloadMediaMessage } = await loadBaileys();
  return downloadMediaMessage(source, 'buffer', {}, { reuploadRequest: sock.updateMediaMessage });
}

module.exports = { uploadImage, imageFromMessage };
