'use strict';

const { cmd } = require('../arslan');
const { resolveYoutubeVideo, mediaBuffer } = require('../lib/ytdl');

const MAX_BYTES = 100 * 1024 * 1024;     // refuse anything bigger
const DOC_ABOVE = 60 * 1024 * 1024;      // send as document above this size

const safeName = (s) => String(s || 'video').replace(/[\\/:*?"<>|\n\r]+/g, ' ').trim().slice(0, 80) || 'video';

cmd({
    pattern: 'video',
    name: 'video',
    alias: ['ytv', 'ytmp4', 'vid'],
    category: 'Download',
    desc: 'Download a YouTube video — video <name or link>',
    filename: __filename
}, async (sock, m) => {
    const query = m.text || (m.quoted && m.quoted.body) || '';
    if (!query) return m.reply(`🎬 *Usage:* ${m.prefix}video <video name or YouTube link>\n\nExample: ${m.prefix}video funny cats`);

    await m.react('🔎').catch(() => {});

    let media;
    try {
        media = await resolveYoutubeVideo(query);
    } catch (e) {
        await m.react('❌').catch(() => {});
        return m.reply(`❌ Could not find or fetch that video.\n\n_${String(e.message).slice(0, 300)}_`);
    }

    const caption =
        `🎬 *${media.title || 'YouTube Video'}*\n\n` +
        (media.channel ? `👤 ${media.channel}\n` : '') +
        (media.duration ? `⏱️ ${media.duration}\n` : '') +
        (media.videoUrl ? `🔗 ${media.videoUrl}\n` : '');

    try {
        await m.react('⬇️').catch(() => {});
        const buffer = await mediaBuffer(media);
        if (buffer.length > MAX_BYTES) throw new Error('video is too large for WhatsApp');

        if (buffer.length > DOC_ABOVE) {
            await sock.sendMessage(m.chat, {
                document: buffer,
                mimetype: 'video/mp4',
                fileName: `${safeName(media.title)}.mp4`,
                caption
            }, { quoted: m.raw });
        } else {
            await sock.sendMessage(m.chat, {
                video: buffer,
                mimetype: 'video/mp4',
                fileName: `${safeName(media.title)}.mp4`,
                caption
            }, { quoted: m.raw });
        }
        await m.react('✅').catch(() => {});
    } catch (e) {
        await m.react('❌').catch(() => {});
        await m.reply(`❌ Failed to send the video: ${e.message}`);
    }
});
