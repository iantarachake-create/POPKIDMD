'use strict';

const { cmd } = require('../arslan');
const { resolveTiktok, urlFrom, sendMedia, safeName, compact } = require('../lib/dl');

const HOST = /tiktok\.com/i;

cmd({
    pattern: 'tiktok',
    name: 'tiktok',
    alias: ['tt', 'tiktokdl', 'ttdl'],
    category: 'Download',
    desc: 'Download a TikTok video (no watermark) — tiktok <link>',
    filename: __filename
}, async (sock, m) => {
    const url = urlFrom(m, HOST);
    if (!url) return m.reply(`🎵 *Usage:* ${m.prefix}tiktok <TikTok link>\n\nYou can also reply to a message that contains the link.`);

    await m.react('🔎').catch(() => {});
    let media;
    try {
        media = await resolveTiktok(url);
    } catch (e) {
        await m.react('❌').catch(() => {});
        return m.reply(`❌ Could not fetch that TikTok.\n\n_${String(e.message).slice(0, 300)}_`);
    }

    const caption =
        `🎵 *${media.title}*\n\n` +
        `👤 ${media.author}\n` +
        (media.views !== 'N/A' ? `👁️ ${compact(media.views)}   ❤️ ${compact(media.likes)}\n` : '') +
        (media.musicTitle ? `🎶 ${media.musicTitle}\n` : '');

    try {
        await m.react('⬇️').catch(() => {});
        await sendMedia(sock, m, { link: media.link, kind: 'video', caption, referer: media.referer, fileName: `${safeName(media.title, 'tiktok')}.mp4` });
        await m.react('✅').catch(() => {});
    } catch (e) {
        await m.react('❌').catch(() => {});
        await m.reply(`❌ Failed to send the video: ${e.message}`);
    }
});

cmd({
    pattern: 'tiktokaudio',
    name: 'tiktokaudio',
    alias: ['tta', 'ttmp3', 'tiktokmp3'],
    category: 'Download',
    desc: 'Get the sound of a TikTok as audio — tta <link>',
    filename: __filename
}, async (sock, m) => {
    const url = urlFrom(m, HOST);
    if (!url) return m.reply(`🎶 *Usage:* ${m.prefix}tta <TikTok link>`);

    await m.react('🔎').catch(() => {});
    try {
        const media = await resolveTiktok(url);
        if (!media.music) throw new Error('this TikTok has no separate sound');
        await m.react('⬇️').catch(() => {});
        await sendMedia(sock, m, { link: media.music, kind: 'audio', referer: media.referer, fileName: `${safeName(media.musicTitle || media.title, 'tiktok')}.mp3` });
        await m.react('✅').catch(() => {});
    } catch (e) {
        await m.react('❌').catch(() => {});
        await m.reply(`❌ Could not get the audio.\n\n_${String(e.message).slice(0, 300)}_`);
    }
});
