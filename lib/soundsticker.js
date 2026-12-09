'use strict';

/**
 * Native WhatsApp "sound stickers" (a sticker that plays its own audio).
 *
 * Wire format (Baileys does not know it, so we patch the protobuf encoder at runtime):
 *   Message.audioStickerMessage (field 134, FutureProofMessage)
 *     └─ message.stickerMessage
 *          └─ StickerMessage.audioMessage (field 26, AudioMessage, Ogg/Opus)
 *
 * Needs FFmpeg with libwebp + libopus.
 */

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { loadBaileys } = require('./baileys');
const { Sticker, StickerTypes, runFfmpeg, buildExif, injectExif, isWebp } = require('./stickerlite');

const MAX_SECONDS = 10;                 // longest sound sticker
const MAX_WEBP_BYTES = 900 * 1024;      // WhatsApp's practical ceiling for animated stickers

const tmp = (name) => path.join(os.tmpdir(), `ss_${Date.now()}_${crypto.randomBytes(4).toString('hex')}_${name}`);
const rm = (f) => { try { fs.unlinkSync(f); } catch (_) { /* ignore */ } };

/* ---------------- protobuf patch ---------------- */

function patchProtobuf(proto) {
  const Msg = proto && proto.Message;
  if (!Msg) throw new Error('this Baileys build has no protobuf Message');
  if (Msg.__soundStickerPatched) return;
  if (!Msg.StickerMessage || !Msg.AudioMessage || !Msg.FutureProofMessage) {
    throw new Error('this Baileys version cannot send sound stickers');
  }

  // StickerMessage: append the audio as field 26
  const stickerEncode = Msg.StickerMessage.encode;
  Msg.StickerMessage.encode = function (message, writer) {
    const attached = message && message.audioMessage;
    if (attached) delete message.audioMessage;
    const w = stickerEncode.call(this, message, writer);
    if (attached) {
      message.audioMessage = attached;
      Msg.AudioMessage.encode(attached, w.uint32(210).fork()).ldelim();
    }
    return w;
  };

  const stickerFromObject = Msg.StickerMessage.fromObject;
  if (typeof stickerFromObject === 'function') {
    Msg.StickerMessage.fromObject = function (obj) {
      const out = stickerFromObject.call(this, obj);
      if (obj && obj.audioMessage) {
        out.audioMessage = Msg.AudioMessage.fromObject ? Msg.AudioMessage.fromObject(obj.audioMessage) : obj.audioMessage;
      }
      return out;
    };
  }

  // Message: wrap the sticker as audioStickerMessage (field 134)
  const msgEncode = Msg.encode;
  Msg.encode = function (message, writer) {
    const wrapper = message && message.audioStickerMessage;
    if (wrapper) {
      delete message.stickerMessage;
      delete message.audioStickerMessage;
    }
    const w = msgEncode.call(this, message, writer);
    if (wrapper) {
      message.audioStickerMessage = wrapper;
      Msg.FutureProofMessage.encode(wrapper, w.uint32(1074).fork()).ldelim();
    }
    return w;
  };

  const msgFromObject = Msg.fromObject;
  if (typeof msgFromObject === 'function') {
    Msg.fromObject = function (obj) {
      const out = msgFromObject.call(this, obj);
      if (obj && obj.audioStickerMessage) {
        const inner = obj.audioStickerMessage.message || obj.audioStickerMessage;
        const innerAudio = obj.audioStickerMessage.message && obj.audioStickerMessage.message.stickerMessage
          && obj.audioStickerMessage.message.stickerMessage.audioMessage;
        if (inner && inner.stickerMessage && innerAudio) inner.stickerMessage.audioMessage = innerAudio;
        out.audioStickerMessage = { message: inner };
        delete out.stickerMessage;
        if (inner) Object.setPrototypeOf(out, inner);
      }
      return out;
    };
  }

  Msg.__soundStickerPatched = true;
}

/* ---------------- building the pieces ---------------- */

/** Any audio/video buffer → Ogg/Opus (mono, 48 kHz) + its length in seconds. */
async function toOpus(buffer, maxSeconds = MAX_SECONDS) {
  const src = tmp('in.bin');
  const dst = tmp('out.ogg');
  fs.writeFileSync(src, buffer);
  try {
    let stderr;
    try {
      stderr = await runFfmpeg([
        '-y', '-i', src, '-vn', '-map', '0:a:0', '-t', String(maxSeconds),
        '-af', 'aresample=48000:async=1:first_pts=0',
        '-c:a', 'libopus', '-b:a', '48k', '-vbr', 'on', '-compression_level', '10',
        '-ac', '1', '-ar', '48000', '-application', 'audio',
        '-avoid_negative_ts', 'make_zero', '-f', 'ogg', dst,
      ]);
    } catch (e) {
      if (/matches no streams|Stream map|Failed to set value '0:a|does not contain any stream|Output file does not contain/i.test(e.message)) {
        throw new Error('there is no sound in that media');
      }
      throw e;
    }
    const ogg = fs.existsSync(dst) ? fs.readFileSync(dst) : Buffer.alloc(0);
    if (ogg.length < 200) throw new Error('there is no sound in that media');

    const times = [...stderr.matchAll(/time=(\d+):(\d+):(\d+(?:\.\d+)?)/g)].pop();
    const seconds = times ? (+times[1]) * 3600 + (+times[2]) * 60 + (+times[3]) : 0;
    return { ogg, seconds: Math.max(1, Math.min(maxSeconds, Math.round(seconds || 5))) };
  } finally {
    rm(src); rm(dst);
  }
}

/** Video → animated 512×512 WebP, exactly `seconds` long, shrunk until it fits. */
async function videoToWebp(buffer, seconds, { full = false } = {}) {
  const src = tmp('in.bin');
  const dst = tmp('out.webp');
  fs.writeFileSync(src, buffer);
  const fit = full
    ? 'scale=512:512:force_original_aspect_ratio=decrease,format=rgba,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000'
    : 'scale=512:512:force_original_aspect_ratio=increase,crop=512:512,format=rgba';
  const ladder = [[12, 50, 512], [10, 36, 512], [8, 24, 512], [6, 16, 512], [6, 14, 384], [5, 10, 320]]; // fps, quality, size
  try {
    let out;
    for (const [fps, q, size] of ladder) {
      const vf = `fps=${fps},${fit}` + (size === 512 ? '' : `,scale=${size}:${size}`);
      try { fs.unlinkSync(dst); } catch (_) { /* ignore */ }
      await runFfmpeg([
        '-y', '-i', src, '-t', String(seconds), '-vf', vf, '-an',
        '-c:v', 'libwebp', '-lossless', '0', '-q:v', String(q),
        '-compression_level', '6', '-loop', '0', '-preset', 'default', dst,
      ]);
      out = fs.readFileSync(dst);
      if (out.length <= MAX_WEBP_BYTES) break;
    }
    if (!out || !out.length) throw new Error('FFmpeg produced an empty sticker');
    return out;
  } finally {
    rm(src); rm(dst);
  }
}

/** Add the pack name to a WebP. */
function withPack(webp, pack) {
  if (!isWebp(webp)) throw new Error('not a valid WebP');
  return injectExif(webp, buildExif(pack || '', '', ['🔊']));
}

/** Image / sticker buffer → still WebP sticker. */
async function imageToWebp(buffer, pack, { full = false } = {}) {
  return new Sticker(buffer, {
    pack, author: '', categories: ['🔊'],
    type: full ? StickerTypes.FULL : StickerTypes.CROPPED, quality: 80,
  }).toBuffer();
}

/* ---------------- sending ---------------- */

async function buildAudioMessage(sock, B, ogg, seconds) {
  const { audioMessage } = await B.prepareWAMessageMedia(
    { audio: ogg, mimetype: 'audio/ogg; codecs=opus', ptt: true },
    { upload: sock.waUploadToServer }
  );
  audioMessage.seconds = seconds;
  audioMessage.ptt = true;
  audioMessage.mimetype = 'audio/ogg; codecs=opus';
  if (!audioMessage.waveform || !audioMessage.waveform.length) {
    audioMessage.waveform = Buffer.from(Array.from({ length: 64 }, (_, i) => 18 + (ogg[(i * 19 + 7) % ogg.length] % 76)));
  }
  return audioMessage;
}

/**
 * Send one sound sticker.
 * @param webp     finished WebP sticker (with pack EXIF)
 * @param animated true for moving stickers
 * @param audio    { ogg, seconds } from toOpus()
 */
async function sendSoundSticker(sock, chat, webp, animated, audio) {
  const B = await loadBaileys();
  patchProtobuf(B.proto);

  const prepared = await B.prepareWAMessageMedia(
    { sticker: webp, isAnimated: !!animated },
    { upload: sock.waUploadToServer }
  );
  prepared.stickerMessage.isAnimated = !!animated;
  prepared.stickerMessage.audioMessage = await buildAudioMessage(sock, B, audio.ogg, audio.seconds);

  await sock.relayMessage(
    chat,
    {
      __proto__: prepared,                       // lets Baileys see "stickerMessage" while our encoder writes field 134
      audioStickerMessage: { message: prepared },
      messageContextInfo: { messageSecret: crypto.randomBytes(32) },
    },
    {}
  );
}

module.exports = {
  MAX_SECONDS, patchProtobuf, toOpus, videoToWebp, imageToWebp, withPack, sendSoundSticker,
};
