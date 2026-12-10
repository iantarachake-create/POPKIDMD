'use strict';

// retrieve — save a view-once photo / video / voice note to your own DM, with sender info.
//   Reply to a view-once message with:
//     .retrieve        → sent privately to your own DM (default)
//     .retrieve here   → sent back in the same chat

const { cmd } = require('../arslan');
const { loadBaileys } = require('../lib/baileys');
const { baileysLogger } = require('../lib/logger');
const { unwrap, getType } = require('../lib/serialize');
const { normJid, jidNum } = require('../lib/utils');

const MEDIA = { imageMessage: 'image', videoMessage: 'video', audioMessage: 'audio' };
const hasKeys = (c) => !!(c && (c.mediaKey || c.directPath || c.url));

const box = (title, body) => {
    const lines = String(body).split('\n').map((l) => (l.startsWith('│') ? l : `│ ${l}`)).join('\n');
    return `╭─❏ 「 ${title} 」\n${lines}\n╰───────────────\n> ©𝐏𝐨𝐰𝐞𝐫𝐞𝐝 𝐁𝐲 𝐏𝐎𝐏𝐊𝐈𝐃 𝐌𝐃`;
};

/** Find the media part: live quote first, then the bot's own message cache (full keys). */
async function findMedia(m) {
    const sources = [];
    if (m.quoted && m.quoted.message) sources.push(m.quoted.message);
    try {
        const cached = await require('../lib/handler').getMessage({ id: m.quoted && m.quoted.id });
        if (cached) sources.push(cached);
    } catch (_) { /* cache unavailable */ }

    for (const msg of sources) {
        const inner = unwrap(msg);
        const type = getType(inner);
        if (MEDIA[type] && hasKeys(inner[type])) {
            return { kind: MEDIA[type], content: inner[type], inner };
        }
    }
    return null;
}

async function download(sock, found, m) {
    const B = await loadBaileys();
    try {
        const stream = await B.downloadContentFromMessage(found.content, found.kind);
        const chunks = [];
        for await (const c of stream) chunks.push(c);
        const buf = Buffer.concat(chunks);
        if (buf.length) return buf;
    } catch (_) { /* fall through */ }

    return B.downloadMediaMessage(
        { key: m.quoted.key, message: found.inner },
        'buffer',
        {},
        { logger: baileysLogger, reuploadRequest: sock.updateMediaMessage }
    );
}

cmd({
    pattern: 'retrieve',
    name: 'retrieve',
    alias: ['rvo', 'getvo'],
    category: 'Tools',
    desc: 'Save a view-once message to your DM (reply to it). Add "here" to send in the chat',
    owner: true,
    filename: __filename
}, async (sock, m) => {
    if (!m.quoted) {
        return m.reply(box('RETRIEVE', `Reply to a view-once message first.\n│ ${m.prefix}retrieve → your DM\n│ ${m.prefix}retrieve here → this chat`));
    }

    await m.react('⌛').catch(() => {});
    const fail = async (text) => {
        await m.react('❌').catch(() => {});
        return m.reply(box('RETRIEVE', text));
    };

    const found = await findMedia(m);
    if (!found) {
        return fail("That's not a view-once message, or WhatsApp already stripped the media.\n│ Reply directly to the view-once message.");
    }

    let buffer;
    try {
        buffer = await download(sock, found, m);
    } catch (e) {
        return fail(`Couldn't download it. It may have expired.\n│ ${String(e.message || e).slice(0, 80)}`);
    }
    if (!buffer || !buffer.length) return fail('The file came back empty — it has probably expired.');

    const here = (m.args[0] || '').toLowerCase() === 'here';
    const dest = here ? m.chat : normJid(sock.user.id);
    const sender = m.quoted.sender || '';
    const mentions = sender ? [sender] : [];
    const caption = box(
        'VIEW ONCE RETRIEVED',
        `Sender: @${jidNum(sender) || 'Unknown'}\n│ 📍 Chat: ${m.isGroup ? 'Group' : 'DM'}\n│ \n│ Saved before it could disappear.`
    );
    const c = found.content;

    try {
        if (found.kind === 'image') {
            await sock.sendMessage(dest, { image: buffer, caption, mentions, mimetype: c.mimetype || 'image/jpeg' });
        } else if (found.kind === 'video') {
            await sock.sendMessage(dest, { video: buffer, caption, mentions, mimetype: c.mimetype || 'video/mp4' });
        } else {
            await sock.sendMessage(dest, { audio: buffer, ptt: c.ptt !== false, mimetype: c.mimetype || 'audio/ogg; codecs=opus' });
            await sock.sendMessage(dest, { text: caption, mentions });
        }
        await m.react('✅').catch(() => {});
    } catch (e) {
        await fail(`Could not send it.\n│ ${String(e.message || e).slice(0, 80)}`);
    }
});
