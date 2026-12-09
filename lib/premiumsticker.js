'use strict';

/**
 * Convert a normal / animated WebP sticker into a "premium" (.was / Lottie) sticker.
 *   stickerToPremiumWas(webpBuffer) -> { was, width, height, frameCount, metadata, accessibilityText, emojis }
 * Needs: sharp, adm-zip
 */

const AdmZip = require('adm-zip');

const MAX_FRAMES = 40;
const FPS = 30;
const MAX_WAS_BYTES = 450 * 1024;

function getSharp() {
  try {
    return require('sharp');
  } catch (_) {
    throw new Error('the "sharp" package is not installed (run: npm install sharp)');
  }
}

async function extractFrames(buffer, maxDim = 512) {
  const sharp = getSharp();
  const meta = await sharp(buffer, { animated: true }).metadata();
  const pages = meta.pages || 1;
  const delays = Array.isArray(meta.delay) && meta.delay.length ? meta.delay : [100];
  const width = meta.width || 512;
  const height = meta.pageHeight || meta.height || 512;

  const frames = [];
  const step = pages > MAX_FRAMES ? Math.ceil(pages / MAX_FRAMES) : 1;
  for (let i = 0; i < pages; i += step) {
    const png = await sharp(buffer, { page: i })
      .resize({ width: Math.min(width, maxDim), height: Math.min(height, maxDim), fit: 'inside', withoutEnlargement: true })
      .png({ compressionLevel: 9, palette: true, quality: 90 })
      .toBuffer();
    let delayMs = 0;
    for (let j = i; j < Math.min(i + step, pages); j++) {
      delayMs += delays[j] || delays[delays.length - 1] || 100;
    }
    frames.push({ png, delayMs: Math.max(delayMs, 40) });
  }

  // merge identical neighbouring frames
  const deduped = [];
  for (const frame of frames) {
    const last = deduped[deduped.length - 1];
    if (last && last.png.equals(frame.png)) last.delayMs += frame.delayMs;
    else deduped.push(frame);
  }
  return { frames: deduped, width: Math.min(width, maxDim), height: Math.min(height, maxDim) };
}

function buildLottie(frames, width, height) {
  const assets = [];
  const layers = [];
  let cursor = 0;

  frames.forEach((frame, idx) => {
    const id = `img_${idx}`;
    assets.push({ id, w: width, h: height, u: '', p: `data:image/png;base64,${frame.png.toString('base64')}`, e: 1 });
    const dur = Math.max(1, Math.round((frame.delayMs / 1000) * FPS));
    layers.push({
      ddd: 0,
      ind: idx + 1,
      ty: 2,
      nm: `frame_${idx}`,
      refId: id,
      sr: 1,
      ks: {
        o: { a: 0, k: 100 },
        r: { a: 0, k: 0 },
        p: { a: 0, k: [width / 2, height / 2, 0] },
        a: { a: 0, k: [width / 2, height / 2, 0] },
        s: { a: 0, k: [100, 100, 100] },
      },
      ao: 0,
      ip: cursor,
      op: cursor + dur,
      st: 0,
      bm: 0,
    });
    cursor += dur;
  });

  if (frames.length === 1) {
    layers[0].op = FPS;
    cursor = FPS;
  }

  return {
    v: '5.12.1',
    fr: FPS,
    ip: 0,
    op: cursor,
    w: width,
    h: height,
    nm: 'sticker',
    ddd: 0,
    assets,
    layers,
    markers: [{ tm: 0, cm: '', dr: 0 }, { tm: cursor, cm: '', dr: 0 }],
    props: {},
  };
}

/** Read the WhatsApp sticker-pack JSON hidden in a WebP's EXIF chunk. */
function readStickerExif(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null;
  if (buffer.toString('ascii', 0, 4) !== 'RIFF' || buffer.toString('ascii', 8, 12) !== 'WEBP') return null;
  const text = buffer.toString('utf8');
  const start = text.indexOf('{"sticker-pack-id"');
  if (start === -1) return null;
  let depth = 0, inStr = false, esc = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') { inStr = true; continue; }
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) {
        try { return JSON.parse(text.slice(start, i + 1)); } catch (_) { return null; }
      }
    }
  }
  return null;
}

function slugPackId(value) {
  const slug = String(value || '').replace(/[^A-Za-z0-9]+/g, '').slice(0, 32);
  return slug || 'POPKIDMD';
}

function buildMetadata(sourceMeta) {
  const meta = sourceMeta || {};
  return {
    'sticker-pack-id': slugPackId(meta['sticker-pack-name'] || 'POPKID-MD'),
    'accessibility-text': 'Premium sticker',
    emojis: Array.isArray(meta.emojis) ? meta.emojis : [],
    'is-first-party-sticker': 0,
    premium: 1,
  };
}

function buildWas(frames, width, height, metadata) {
  const lottieJson = Buffer.from(JSON.stringify(buildLottie(frames, width, height)), 'utf8');
  const zip = new AdmZip();
  zip.addFile('animation/animation.json', lottieJson);
  zip.addFile('animation/animation_secondary.json', lottieJson);
  zip.addFile('animation/animation.json.overridden_metadata', Buffer.from(JSON.stringify(metadata || {}), 'utf8'));
  return zip.toBuffer();
}

async function stickerToPremiumWas(buffer) {
  const metadata = buildMetadata(readStickerExif(buffer));

  let { frames, width, height } = await extractFrames(buffer);
  if (!frames.length) throw new Error('no frames found in sticker');

  let was = buildWas(frames, width, height, metadata);
  for (const size of [384, 256]) { // too big? shrink and retry
    if (was.length <= MAX_WAS_BYTES) break;
    ({ frames, width, height } = await extractFrames(buffer, size));
    was = buildWas(frames, width, height, metadata);
  }

  return {
    was,
    width,
    height,
    frameCount: frames.length,
    metadata,
    accessibilityText: metadata['accessibility-text'],
    emojis: metadata.emojis,
  };
}

module.exports = { stickerToPremiumWas, readStickerExif };
