'use strict';

// Sound sticker — a sticker that plays its own audio when tapped.
//   • Reply to a VIDEO with .asticker            → sticker with the video's sound
//   • Reply to a PHOTO / STICKER with .asticker  → then reply to a voice note / audio / video
//                                                  with .asticker (within 60 seconds) to add the sound
//   • .asticker full    keep the whole picture (no cropping)
//   • .asticker cancel  cancel a waiting session

const { cmd } = require('../arslan');
const config = require('../lib/config');
const { loadBaileys } = require('../lib/baileys');
const { baileysLogger } = require('../lib/logger');
const S = require('../lib/soundsticker');

const KINDS = { imageMessage: 'image', videoMessage: 'video', stickerMessage: 'sticker', audioMessage: 'audio' };
const SESSION_TTL = 60 * 1000;
const sessions = new Map(); // chat:sender → { webp, animated, timer }

// one job at a time (ffmpeg is heavy)
let chain = Promise.resolve();
const enqueue = (job) => {
    const run = chain.then(job, job);
    chain = run.catch(() => {});
    return run;
};

function endSession(key) {
    const s = sessions.get(key);
    if (s) clearTimeout(s.timer);
    sessions.delete(key);
}

/** The media in the message itself, or in the message it replies to. */
function findMedia(m) {
    if (KINDS[m.type]) return { content: m.message[m.type], kind: KINDS[m.type], key: m.key, message: m.message };
    const q = m.quoted;
    if (q && KINDS[q.type]) return { content: q.message[q.type], kind: KINDS[q.type], key: q.key, message: q.message };
    return null;
}

async function download(sock, media) {
    const B = await loadBaileys();
    const dlKind = media.kind;
    try {
        const stream = await B.downloadContentFromMessage(media.content, dlKind);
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
    pattern: 'asticker',
    name: 'asticker',
    alias: ['soundsticker', 'audiosticker', 'saudio', 'sstick'],
    category: 'Tools',
    desc: 'Sound sticker — reply to a video (or photo, then an audio)',
    filename: __filename
}, async (sock, m) => {
    const p = m.prefix;
    const sessionKey = `${m.chat}:${m.sender}`;
    const arg = (m.text || '').trim().toLowerCase();
    const full = /\b(full|whole|fit|contain)\b/.test(arg);
    const session = sessions.get(sessionKey);

    if (/^(cancel|stop)$/.test(arg)) {
        if (!session) return m.reply('There is no sound sticker waiting.');
        endSession(sessionKey);
        return m.reply('✅ Cancelled.');
    }

    const media = findMedia(m);
    if (!media) {
        return m.reply(
            `🔊 *Sound sticker*\n\n` +
            `• Reply to a *video* with *${p}asticker*\n` +
            `• Or reply to a *photo / sticker* with *${p}asticker*, then reply to a voice note / audio with *${p}asticker*\n\n` +
            `Add *full* to keep the whole picture.`
        );
    }

    const done = (emoji) => m.react(emoji).catch(() => {});

    try {
        // ---- step 2: audio (or video) arrives while a photo/sticker is waiting ----
        if (session && (media.kind === 'audio' || media.kind === 'video')) {
            await done('⏳');
            await enqueue(async () => {
                const audio = await S.toOpus(await download(sock, media));
                await S.sendSoundSticker(sock, m.chat, session.webp, session.animated, audio);
            });
            endSession(sessionKey);
            return done('✅');
        }

        if (media.kind === 'audio') {
            return m.reply(`Reply to a photo / sticker / video with *${p}asticker* first.`);
        }

        await done('⏳');
        const original = await download(sock, media);
        if (!original || !original.length) throw new Error('could not download the media');
        const pack = config.botName;

        // ---- video: use its own sound ----
        if (media.kind === 'video') {
            if (Number(media.content.seconds || 0) > 60) throw new Error('video is too long (max 60 seconds)');
            let audio = null;
            try { audio = await S.toOpus(original); } catch (e) {
                if (!/no sound/i.test(e.message)) throw e;
            }
            if (audio) {
                await enqueue(async () => {
                    const webp = S.withPack(await S.videoToWebp(original, audio.seconds, { full }), pack);
                    await S.sendSoundSticker(sock, m.chat, webp, true, audio);
                });
                return done('✅');
            }
            // silent video → wait for an audio
            const webp = await enqueue(async () => S.withPack(await S.videoToWebp(original, 6, { full }), pack));
            return startSession(m, sessionKey, webp, true, p);
        }

        // ---- photo / sticker: wait for an audio ----
        const webp = await enqueue(() => S.imageToWebp(original, pack, { full }));
        return startSession(m, sessionKey, webp, media.kind === 'sticker' && !!media.content.isAnimated, p);
    } catch (e) {
        await done('❌');
        await m.reply(`❌ Could not make the sound sticker.\n\n_${String(e.message).slice(0, 180)}_`);
    }
});

function startSession(m, key, webp, animated, p) {
    endSession(key);
    const timer = setTimeout(() => sessions.delete(key), SESSION_TTL);
    sessions.set(key, { webp, animated, timer });
    return m.react('🎵').catch(() => {}).then(() =>
        m.reply(`🔊 Ready! Now reply to a *voice note / audio / video* with *${p}asticker* (within 60 seconds).\nCancel: *${p}asticker cancel*`)
    );
}
