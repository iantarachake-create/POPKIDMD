const { cmd } = require('../arslan');
const { loadBaileys } = require('../lib/baileys');
const { unwrap, getType } = require('../lib/serialize');
const handler = require('../lib/handler');
const { log, baileysLogger } = require('../lib/logger');

const KINDS = { imageMessage: 'image', videoMessage: 'video', audioMessage: 'audio' };

function hasDownloadableMedia(msg) {
    const type = getType(msg || {});
    if (!KINDS[type]) return false;
    const c = msg[type];
    return !!(c && c.mediaKey && (c.url || c.directPath));
}

cmd({
    pattern: 'vv',
    name: 'vv',
    alias: ['viewonce', 'reveal', 'vo'],
    category: 'Tools',
    desc: 'Reveal a view-once photo, video or voice note — reply to it with vv',
    owner: true,
    filename: __filename
}, async (sock, m) => {
    const q = m.quoted;
    if (!q) return m.reply(`Reply to a view-once message with ${m.prefix}vv`);

    const candidates = [];

    try {
        const cached = await handler.getMessage({ id: q.id });
        if (cached) candidates.push(unwrap(cached));
    } catch (_) { /* ignore cache lookup error */ }

    if (q.raw?.message) candidates.push(unwrap(q.raw.message));
    if (q.message) candidates.push(unwrap(q.message));

    const quotedFromRaw = m.raw?.message?.extendedTextMessage?.contextInfo?.quotedMessage
        || m.raw?.message?.viewOnceMessage?.message
        || m.raw?.message?.viewOnceMessageV2?.message
        || m.raw?.message?.viewOnceMessageV2Extension?.message;
    if (quotedFromRaw) candidates.push(unwrap(quotedFromRaw));

    const msg = candidates.find(hasDownloadableMedia) || candidates.find((c) => KINDS[getType(c || {})]) || q.message;
    const type = getType(msg || {});
    const kind = KINDS[type];
    if (!kind) return m.reply('That is not a photo, video or voice note.');

    const content = msg[type];
    const hasMedia = hasDownloadableMedia(msg);

    let buffer;
    let reason = '';
    try {
        const B = await loadBaileys();
        buffer = await B.downloadMediaMessage(
            { key: q.key, message: msg },
            'buffer',
            {},
            { logger: baileysLogger, reuploadRequest: sock.updateMediaMessage }
        );
    } catch (e) {
        reason = String((e && e.message) || e).slice(0, 120);
        log.warn(`vv failed: ${reason} | has media keys: ${hasMedia} | fields: ${Object.keys(content || {}).join(',')}`);
    }

    if (!buffer) {
        return m.reply(
            hasMedia
                ? `Couldn't open it (${reason || 'download failed'}).`
                : "Couldn't open it. WhatsApp did not include media keys or a URL with this message, and it wasn't found in the bot's message cache."
        );
    }

    const caption = content.caption || '';
    if (kind === 'image') return sock.sendMessage(m.chat, { image: buffer, caption }, { quoted: m.raw });
    if (kind === 'video') return sock.sendMessage(m.chat, { video: buffer, caption, mimetype: content.mimetype || 'video/mp4' }, { quoted: m.raw });
    return sock.sendMessage(m.chat, { audio: buffer, mimetype: content.mimetype || 'audio/ogg; codecs=opus', ptt: !!content.ptt }, { quoted: m.raw });
});
