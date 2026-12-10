'use strict';

// Post media or text as a GROUP STATUS (owner only).
//   In a group:   .gstatus <text>                 (or reply to media / text)
//   In private:   .gstatus <group link or jid> [text]
//                 .gstatus 3 <group link or jid> [text]      post 3 times
//                 .gstatus all [text]                         post in ALL groups
//   Add media by sending it with the command as caption, or by replying to it.

const crypto = require('crypto');
const { cmd } = require('../arslan');
const { loadBaileys } = require('../lib/baileys');
const { baileysLogger } = require('../lib/logger');

const KINDS = { imageMessage: 'image', videoMessage: 'video', audioMessage: 'audio', stickerMessage: 'sticker' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Find media: the message itself first, then the replied-to message. */
function findMedia(m) {
    if (KINDS[m.type]) return { content: m.message[m.type], kind: KINDS[m.type], key: m.key, message: m.message };
    const q = m.quoted;
    if (q && KINDS[q.type]) return { content: q.message[q.type], kind: KINDS[q.type], key: q.key, message: q.message };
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

/** Build the status content for one post. */
function buildContent(media, buffer, text) {
    if (!media) return { text: text || '' };
    const c = media.content;
    switch (media.kind) {
        case 'image': return { image: buffer, caption: text || '' };
        case 'video': return { video: buffer, caption: text || '', gifPlayback: !!c.gifPlayback, mimetype: c.mimetype || 'video/mp4' };
        case 'audio': return { audio: buffer, mimetype: c.mimetype || 'audio/mp4', ptt: !!c.ptt };
        default: return { sticker: buffer, mimetype: c.mimetype || 'image/webp' };
    }
}

/** Post one group status. Uses sock.sendGroupStatus when the Baileys build has it. */
async function postStatus(sock, jid, content) {
    if (typeof sock.sendGroupStatus === 'function') return sock.sendGroupStatus(jid, content);

    const B = await loadBaileys();
    const inner = await B.generateWAMessageContent(content, { upload: sock.waUploadToServer });
    const msg = B.generateWAMessageFromContent(
        jid,
        {
            messageContextInfo: { messageSecret: crypto.randomBytes(32) },
            groupStatusMessageV2: { message: inner }
        },
        { userJid: sock.user.id }
    );
    await sock.relayMessage(jid, msg.message, { messageId: msg.key.id });
}

/** Group link or jid → group jid. */
async function resolveGroup(sock, input) {
    if (input.includes('@g.us')) return input.trim();
    if (input.includes('chat.whatsapp.com')) {
        const code = input.split('chat.whatsapp.com/')[1].split(/[?\s]/)[0];
        const info = await sock.groupGetInviteInfo(code);
        const jid = info && (info.id || info.groupId || info.gid);
        if (!jid) throw new Error('invalid or expired group link');
        return jid;
    }
    throw new Error('give a group link or a jid (...@g.us)');
}

cmd({
    pattern: 'gstatus',
    name: 'gstatus',
    alias: ['groupstatus', 'gs', 'gstat', 'groupst', 'gstatuspost'],
    category: 'Group',
    desc: 'Post media or text as a group status — gstatus <text>',
    owner: true,
    filename: __filename
}, async (sock, m) => {
    const usage =
        `📣 *Group status*\n\n` +
        `In a group:\n${m.prefix}gstatus <text>\nOr reply to media / text with ${m.prefix}gstatus\n\n` +
        `In private chat:\n${m.prefix}gstatus <group link or jid> [text]\n` +
        `${m.prefix}gstatus 3 <group link or jid> [text] — post 3 times\n` +
        `${m.prefix}gstatus all [text] — post in ALL groups`;

    const parts = m.text ? m.text.split(/\s+/) : [];
    const media = findMedia(m);
    const quotedText = !media && m.quoted ? (m.quoted.body || '') : '';

    let mode = 'here';   // here | target | all
    let target = null;
    let count = 1;
    let text = m.text;

    if ((parts[0] || '').toLowerCase() === 'all') {
        mode = 'all';
        text = parts.slice(1).join(' ');
    } else if (!m.isGroup) {
        mode = 'target';
        let i = 0;
        if (/^\d+$/.test(parts[0] || '') && parts[1]) { count = Math.min(parseInt(parts[0], 10) || 1, 50); i = 1; }
        if (!parts[i]) return m.reply(usage);
        target = parts[i];
        text = parts.slice(i + 1).join(' ');
    }

    text = (text || '').trim() || (quotedText ? quotedText.trim() : '');
    if (!media && !text) return m.reply(usage);

    await m.react('⌛').catch(() => {});

    try {
        let buffer = null;
        if (media) {
            buffer = await download(sock, media);
            if (!buffer || !buffer.length) throw new Error('downloaded media was empty');
        }
        const content = buildContent(media, buffer, text);

        if (mode === 'all') {
            const all = await sock.groupFetchAllParticipating();
            const jids = Object.keys(all);
            if (!jids.length) throw new Error('the bot is not in any group');

            const failed = [];
            let ok = 0;
            for (const jid of jids) {
                try {
                    await postStatus(sock, jid, content);
                    ok++;
                } catch (e) {
                    failed.push(`• ${(all[jid] && all[jid].subject) || jid}: ${String(e.message).slice(0, 60)}`);
                }
                await sleep(500);
            }
            await m.react('✅').catch(() => {});
            return m.reply(`📣 *Group status report*\n\n✅ Success: ${ok}/${jids.length}\n❌ Failed: ${failed.length}/${jids.length}` + (failed.length ? `\n\n${failed.join('\n')}` : ''));
        }

        const jid = mode === 'here' ? m.chat : await resolveGroup(sock, target);
        let posted = 0;
        let stopped = null;
        for (let i = 0; i < count; i++) {
            try {
                await postStatus(sock, jid, content);
                posted++;
            } catch (e) { stopped = e; break; }
            if (i < count - 1) await sleep(700);
        }
        if (!posted && stopped) throw stopped;

        await m.react('✅').catch(() => {});
        if (mode === 'target') {
            await m.reply(`✅ Status posted to the group!` + (count > 1 ? ` (${posted}/${count} posted${stopped ? `, stopped: ${stopped.message}` : ''})` : ''));
        }
    } catch (e) {
        console.error('gstatus error:', e);
        await m.react('❌').catch(() => {});
        await m.reply(`❌ Group status failed: ${e.message || e}`);
    }
});
