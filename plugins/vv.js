'use strict';

const { cmd } = require('../arslan');
const { loadBaileys } = require('../lib/baileys');
const { unwrap, getType } = require('../lib/serialize');
const handler = require('../lib/handler');
const { log, baileysLogger } = require('../lib/logger');

const KINDS = { imageMessage: 'image', videoMessage: 'video', audioMessage: 'audio' };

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

    // prefer the full original message the bot saw, fall back to the quoted copy
    let msg = null;
    try {
        const cached = await handler.getMessage({ id: q.id });
        if (cached) msg = unwrap(cached);
    } catch (_) { /* use the quoted copy */ }
    if (!msg || !KINDS[getType(msg)]) msg = q.message;

    const type = getType(msg || {});
    const kind = KINDS[type];
    if (!kind) return m.reply('That is not a photo, video or voice note.');
    const content = msg[type];

    let buffer;
    let reason = '';
    const hasMedia = !!(content && content.mediaKey && (content.url || content.directPath));
    try {
        const B = await loadBaileys();
        buffer = await B.downloadMediaMessage(
            { key: q.key, message: msg }, 'buffer', {},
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
                : "Couldn't open it. WhatsApp did not send the media with this message."
        );
    }

    const caption = content.caption || '';
    if (kind === 'image') return sock.sendMessage(m.chat, { image: buffer, caption }, { quoted: m.raw });
    if (kind === 'video') return sock.sendMessage(m.chat, { video: buffer, caption, mimetype: content.mimetype || 'video/mp4' }, { quoted: m.raw });
    return sock.sendMessage(m.chat, { audio: buffer, mimetype: content.mimetype || 'audio/ogg; codecs=opus', ptt: !!content.ptt }, { quoted: m.raw });
});
