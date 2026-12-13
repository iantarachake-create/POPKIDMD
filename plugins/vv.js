'use strict';

// View-once downloader.   .vv   (reply to a view-once image / video / audio)

const { cmd } = require('../arslan');
const { loadBaileys } = require('../lib/baileys');
const antiviewonce = require('../lib/antiviewonce');

const box = (title, body) => {
    const lines = String(body).split('\n').map((l) => (l.startsWith('│') ? l : `│ ${l}`)).join('\n');
    return `╭─❏ 「 ${title} 」\n${lines}\n╰───────────────\n> ©𝐏𝐨𝐰𝐞𝐫𝐞𝐝 𝐁𝐲 𝐱𝐡_𝐜𝐥𝐢𝐧𝐭𝐨𝐧`;
};

const unwrapVO = (msg) => {
    if (!msg) return null;
    const voKeys = ['viewOnceMessageV2Extension', 'viewOnceMessageV2', 'viewOnceMessage'];
    for (const k of voKeys) {
        if (msg[k] && msg[k].message) return msg[k].message;
    }
    return msg;
};

const mediaKind = (inner) => {
    if (!inner) return null;
    if (inner.imageMessage) return 'image';
    if (inner.videoMessage) return 'video';
    if (inner.audioMessage) return 'audio';
    return null;
};

const hasKeys = (mm) => !!(mm && (mm.url || mm.directPath || mm.mediaKey));

// Download a media node with its own keys → Buffer
async function download(media, kind) {
    const B = await loadBaileys();
    const stream = await B.downloadContentFromMessage(media, kind);
    const chunks = [];
    for await (const chunk of stream) chunks.push(chunk);
    return Buffer.concat(chunks);
}

// Pull { kind, media } out of a (possibly view-once wrapped) message
function pick(message) {
    const inner = unwrapVO(message);
    const kind = mediaKind(inner);
    return { kind, media: kind ? inner[kind + 'Message'] : null };
}

cmd({
    pattern: 'vv',
    name: 'vv',
    alias: ['vv2', 'viewonce', 'readviewonce'],
    category: 'Tools',
    desc: 'Download a view-once image, video or audio (reply to it)',
    filename: __filename
}, async (sock, m) => {
    const react = (e) => m.react(e).catch(() => {});

    await react('⌛');

    if (!m.quoted) {
        await react('❌');
        return m.reply(box('VIEW ONCE 2', 'Reply to a view-once image, video or audio.\n│ I will download it with that message\u2019s own keys.'));
    }

    const fail = async (text) => {
        await react('❌');
        return m.reply(box('VIEW ONCE 2', text));
    };

    try {
        let buffer = null;
        let usedKind = null;
        let usedMedia = null;

        // 0) copy saved on arrival by .antiviewonce (WhatsApp strips the keys from quoted view-once)
        const saved = antiviewonce.get(m.quoted.id);
        if (saved) {
            buffer = saved.buffer;
            usedKind = saved.kind;
            usedMedia = { mimetype: saved.mimetype, ptt: saved.ptt };
        }

        // 1) the quoted message exactly as WhatsApp sent it (contextInfo)
        const ctx = m.message && m.message[m.type] && m.message[m.type].contextInfo;
        const rawQuoted = (ctx && ctx.quotedMessage) || null;

        if (!buffer) {
            const first = pick(rawQuoted);
            usedKind = first.kind;
            usedMedia = first.media;
        }

        if (!buffer && usedMedia && hasKeys(usedMedia)) {
            try { buffer = await download(usedMedia, usedKind); } catch (e) { /* try fallback */ }
        }

        // 2) fallback: the serialized quoted message
        if (!buffer || !buffer.length) {
            try {
                const alt = pick(m.quoted.message);
                if (alt.media && hasKeys(alt.media)) {
                    buffer = await download(alt.media, alt.kind);
                    usedKind = alt.kind;
                    usedMedia = alt.media;
                }
            } catch (e) { /* nothing more to try */ }
        }

        if (!buffer || !buffer.length) {
            return await fail('WhatsApp stripped the keys from this view-once, so there is nothing to download.\n│ Turn .antiviewonce on BEFORE someone sends one, then use .vv to get the saved copy.');
        }

        const caption = box('VIEW ONCE 2', 'Here is your media.');
        if (usedKind === 'image') {
            await sock.sendMessage(m.chat, { image: buffer, caption }, { quoted: m.raw });
        } else if (usedKind === 'video') {
            await sock.sendMessage(m.chat, { video: buffer, caption }, { quoted: m.raw });
        } else {
            const mime = (usedMedia && usedMedia.mimetype) || 'audio/ogg; codecs=opus';
            const isPtt = !usedMedia || usedMedia.ptt !== false;
            await sock.sendMessage(m.chat, { audio: buffer, ptt: isPtt, mimetype: mime }, { quoted: m.raw });
        }
        await react('✅');
    } catch (error) {
        console.error('[VV2]', (error && error.message) || error);
        await react('❌');
        return m.reply(box('VIEW ONCE 2', `Something broke. Please try again.\n│ ${String((error && error.message) || error).slice(0, 80)}`));
    }
});
