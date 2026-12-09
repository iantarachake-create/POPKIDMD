'use strict';

// Make a sticker from an image / short video / gif.
//   Send an image with the caption ".sticker"  — or reply to an image / video / sticker with ".sticker"
//   Add "full" to keep the whole picture instead of cropping:  .sticker full

const { cmd } = require('../arslan');
const config = require('../lib/config');
const { loadBaileys } = require('../lib/baileys');
const { baileysLogger } = require('../lib/logger');
const { Sticker, StickerTypes } = require('../lib/stickerlite');

const KINDS = { imageMessage: 'image', videoMessage: 'video', stickerMessage: 'sticker' };

// one sticker at a time (ffmpeg is heavy)
let chain = Promise.resolve();
const enqueue = (job) => {
    const run = chain.then(job, job);
    chain = run.catch(() => {});
    return run;
};

/** Find the media: the message itself first, then the replied-to message. */
function findMedia(m) {
    if (KINDS[m.type]) {
        return { content: m.message[m.type], kind: KINDS[m.type], key: m.key, message: m.message };
    }
    const q = m.quoted;
    if (q && KINDS[q.type]) {
        return { content: q.message[q.type], kind: KINDS[q.type], key: q.key, message: q.message };
    }
    return null;
}

async function download(sock, media) {
    const B = await loadBaileys();
    try {
        const stream = await B.downloadContentFromMessage(media.content, media.kind);
        const chunks = [];
        for await (const c of stream) chunks.push(c);
        const buf = Buffer.concat(chunks);
        if (buf.length) return buf;
    } catch (_) { /* try the full download */ }

    return B.downloadMediaMessage(
        { key: media.key, message: media.message },
        'buffer',
        {},
        { logger: baileysLogger, reuploadRequest: sock.updateMediaMessage }
    );
}

cmd({
    pattern: 'sticker',
    name: 'sticker',
    alias: ['s', 'stick', 'stiker'],
    category: 'Tools',
    desc: 'Make a sticker from an image/video — reply or caption. Add "full" to keep the whole picture',
    filename: __filename
}, async (sock, m) => {
    const media = findMedia(m);
    if (!media) {
        return m.reply(`🖼️ Send or reply to an *image / short video* with *${m.prefix}sticker*\n\nTip: *${m.prefix}sticker full* keeps the whole picture (no cropping).`);
    }

    if (media.kind === 'video') {
        const mb = Number(media.content.fileLength || 0) / (1024 * 1024);
        if (mb > 8) return m.reply(`❌ Video is too big (${mb.toFixed(1)} MB). Max is 8 MB.`);
        if (Number(media.content.seconds || 0) > 30) return m.reply('❌ Videos must be 30 seconds or shorter.');
    }

    await m.react('⏳').catch(() => {});

    try {
        const stickerBuffer = await enqueue(async () => {
            const buffer = await download(sock, media);
            if (!buffer || !buffer.length) throw new Error('downloaded media was empty');

            const keepWhole = /\b(full|whole|fit|contain)\b/i.test(m.text || '');
            return new Sticker(buffer, {
                pack: config.botName,
                author: '',
                type: keepWhole ? StickerTypes.FULL : StickerTypes.CROPPED,
                categories: ['🤩', '🎉'],
                quality: media.kind === 'video' ? 40 : 90,
            }).toBuffer();
        });

        await sock.sendMessage(m.chat, { sticker: stickerBuffer }, { quoted: m.raw });
        await m.react('✅').catch(() => {});
    } catch (e) {
        await m.react('❌').catch(() => {});
        await m.reply(`❌ Could not make the sticker.\n\n_${String(e.message).slice(0, 150)}_`);
    }
});
