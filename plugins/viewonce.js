'use strict';

// vv — reveal a view-once photo / video / voice note.
//   Reply to a view-once message with:
//     .vv   → send it back in the same chat
//     .vv2  → send it privately to your own DM (nobody in the chat sees it)

const { cmd } = require('../arslan');
const { loadBaileys } = require('../lib/baileys');
const { baileysLogger } = require('../lib/logger');
const { unwrap, getType } = require('../lib/serialize');
const { normJid } = require('../lib/utils');

const MEDIA = {
    imageMessage: 'image',
    videoMessage: 'video',
    audioMessage: 'audio',
};

/** Describe a message for diagnostics (never prints keys/secrets). */
function describe(label, msg) {
    if (!msg) return `${label}: none`;
    const top = Object.keys(msg).join(',');
    const inner = unwrap(msg);
    const type = getType(inner);
    const c = (inner && inner[type]) || {};
    return `${label}: ${top} → ${type || '?'} [mediaKey:${c.mediaKey ? 'y' : 'n'} path:${c.directPath ? 'y' : 'n'} url:${c.url ? 'y' : 'n'}]`;
}

/** Find the media part of the quoted message (checks the live quote first, then our message cache). */
async function findMedia(m) {
    const sources = [];
    if (m.quoted && m.quoted.message) sources.push(['quote', m.quoted.message]);

    // fallback: the original message may still be in the bot's cache with its full media keys
    let cached = null;
    try {
        cached = await require('../lib/handler').getMessage({ id: m.quoted && m.quoted.id });
    } catch (_) { /* cache not available */ }
    if (cached) sources.push(['cache', cached]);

    const diag = [describe('quote', sources.find((s) => s[0] === 'quote')?.[1]), describe('cache', cached)];

    for (const [, msg] of sources) {
        const inner = unwrap(msg);
        const type = getType(inner);
        if (MEDIA[type] && inner[type] && (inner[type].mediaKey || inner[type].directPath || inner[type].url)) {
            return { type, kind: MEDIA[type], content: inner[type], inner, diag };
        }
    }
    return { diag };
}

async function download(sock, found, m) {
    const B = await loadBaileys();

    // 1) stream straight from the media content (does not depend on message keys)
    try {
        const stream = await B.downloadContentFromMessage(found.content, found.kind);
        const chunks = [];
        for await (const c of stream) chunks.push(c);
        const buf = Buffer.concat(chunks);
        if (buf.length) return buf;
    } catch (_) { /* try the next method */ }

    // 2) full Baileys download, with a re-upload request if the media link expired
    return B.downloadMediaMessage(
        { key: m.quoted.key, message: found.inner },
        'buffer',
        {},
        { logger: baileysLogger, reuploadRequest: sock.updateMediaMessage }
    );
}

cmd({
    pattern: 'vv',
    name: 'vv',
    alias: ['vv2', 'viewonce', 'reveal', 'readviewonce'],
    category: 'Tools',
    desc: 'Reveal a view-once message (reply to it). vv = here, vv2 = send to my DM',
    owner: true,
    filename: __filename
}, async (sock, m) => {
    if (!m.quoted) {
        return m.reply(`👁️ Reply to a *view-once* photo, video or voice note with *${m.prefix}vv*\n(use *${m.prefix}vv2* to receive it privately in your DM)`);
    }

    const found = await findMedia(m);
    if (!found.kind) {
        return m.reply('❌ I can\'t open that message.\nReply directly to the *view-once* message.\n\n🔧 ' + found.diag.join('\n🔧 '));
    }

    await m.react('⏳').catch(() => {});

    let buffer;
    try {
        buffer = await download(sock, found, m);
    } catch (e) {
        await m.react('❌').catch(() => {});
        return m.reply(`❌ Could not download it: ${e.message || e}\nIt may have expired or already been removed from WhatsApp servers.`);
    }
    if (!buffer || !buffer.length) {
        await m.react('❌').catch(() => {});
        return m.reply('❌ The file came back empty — it has probably expired.');
    }

    const c = found.content;
    const caption = c.caption || '';
    const toDM = m.command === 'vv2';
    const dest = toDM ? normJid(sock.user.id) : m.chat;
    const opts = toDM ? {} : { quoted: m.raw };

    let payload;
    if (found.kind === 'image') {
        payload = { image: buffer, caption, mimetype: c.mimetype || 'image/jpeg' };
    } else if (found.kind === 'video') {
        payload = { video: buffer, caption, mimetype: c.mimetype || 'video/mp4' };
    } else {
        payload = { audio: buffer, mimetype: c.mimetype || 'audio/ogg; codecs=opus', ptt: !!c.ptt };
    }

    try {
        await sock.sendMessage(dest, payload, opts);
        await m.react('✅').catch(() => {});
    } catch (e) {
        await m.react('❌').catch(() => {});
        await m.reply(`❌ Could not send it: ${e.message || e}`);
    }
});
