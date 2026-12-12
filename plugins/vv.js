const { cmd } = require('../arslan');
const { downloadContentFromMessage } = require('@whiskeysockets/baileys');

// View-once media is wrapped: { viewOnceMessageV2: { message: { imageMessage } } }
function unwrap(msg) {
    let cur = msg;
    for (let i = 0; i < 5 && cur; i++) {
        const inner =
            cur.viewOnceMessageV2?.message ||
            cur.viewOnceMessageV2Extension?.message ||
            cur.viewOnceMessage?.message ||
            cur.ephemeralMessage?.message ||
            cur.documentWithCaptionMessage?.message;
        if (!inner) break;
        cur = inner;
    }
    return cur || {};
}

cmd({
    pattern: "vv",
    name: 'viewonce',
    category: 'Tools',
    description: 'Download view once messages',
    aliases: ['vo', 'once'],
    tags: ['tools'],
    filename: __filename
}, async (sock, m) => {
    try {
        if (!m.quoted) return m.reply('Please reply to a view-once message.');

        const content = unwrap(m.quoted.message);
        const type = ['imageMessage', 'videoMessage', 'audioMessage'].find(t => content[t]);
        if (!type) return m.reply('No downloadable view-once media found (it may already be opened/expired).');

        const node = content[type];
        const kind = type.replace('Message', '');
        const stream = await downloadContentFromMessage(node, kind);
        const chunks = [];
        for await (const c of stream) chunks.push(c);
        const buffer = Buffer.concat(chunks);
        if (!buffer.length) throw new Error('empty buffer');

        // send to the chat where the command was used
        if (kind === 'image') {
            await sock.sendMessage(m.from, { image: buffer, caption: node.caption || 'View Once Image Saved' }, { quoted: m.raw });
        } else if (kind === 'video') {
            await sock.sendMessage(m.from, { video: buffer, caption: node.caption || 'View Once Video Saved' }, { quoted: m.raw });
        } else {
            await sock.sendMessage(m.from, { audio: buffer, mimetype: node.mimetype || 'audio/ogg; codecs=opus', ptt: !!node.ptt }, { quoted: m.raw });
        }
    } catch (err) {
        console.error('Save media error:', err);
        m.reply('Failed to download media: ' + (err.message || 'unknown error'));
    }
});
