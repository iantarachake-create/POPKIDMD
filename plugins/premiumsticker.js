'use strict';

// Reply to a sticker with ".premiumsticker" to turn it into a premium sticker.

const { cmd } = require('../arslan');
const { loadBaileys } = require('../lib/baileys');
const { baileysLogger } = require('../lib/logger');
const { stickerToPremiumWas } = require('../lib/premiumsticker');

async function downloadSticker(sock, m, stickerMsg) {
    const B = await loadBaileys();
    try {
        const stream = await B.downloadContentFromMessage(stickerMsg, 'sticker');
        const chunks = [];
        for await (const c of stream) chunks.push(c);
        const buf = Buffer.concat(chunks);
        if (buf.length) return buf;
    } catch (_) { /* try the full download below */ }

    return B.downloadMediaMessage(
        { key: m.quoted.key, message: m.quoted.message },
        'buffer',
        {},
        { logger: baileysLogger, reuploadRequest: sock.updateMediaMessage }
    );
}

cmd({
    pattern: 'premiumsticker',
    name: 'premiumsticker',
    alias: ['premsticker', 'premiumstk', 'premstk', 'topremium'],
    category: 'Tools',
    desc: 'Turn a sticker into a premium sticker (reply to a sticker)',
    filename: __filename
}, async (sock, m) => {
    const stickerMsg = m.quoted && m.quoted.message && m.quoted.message.stickerMessage;
    if (!stickerMsg) {
        return m.reply(`✨ Reply to a *sticker* with *${m.prefix}premiumsticker*`);
    }
    if (stickerMsg.premium === 1 || stickerMsg.isLottie) {
        return m.reply('❌ That sticker is already premium.');
    }

    await m.react('⏳').catch(() => {});

    let buffer;
    try {
        buffer = await downloadSticker(sock, m, stickerMsg);
    } catch (_) { /* handled below */ }
    if (!buffer || !buffer.length) {
        await m.react('❌').catch(() => {});
        return m.reply('❌ Could not download that sticker.');
    }

    let out;
    try {
        out = await stickerToPremiumWas(buffer);
    } catch (e) {
        await m.react('❌').catch(() => {});
        return m.reply(`❌ Could not convert the sticker: ${e.message}`);
    }

    try {
        await sock.sendMessage(m.chat, {
            sticker: out.was,
            mimetype: 'application/was',
            isLottie: true,
            premium: 1,
            isAnimated: true,
            width: out.width,
            height: out.height,
            accessibilityLabel: out.accessibilityText || 'Premium sticker'
        }, { quoted: m.raw });
        await m.react('✅').catch(() => {});
    } catch (e) {
        await m.react('❌').catch(() => {});
        await m.reply(`❌ Could not send it: ${e.message}`);
    }
});
