'use strict';

const { cmd } = require('../arslan');
const { resolveTwitter, urlFrom, sendMedia, safeName } = require('../lib/dl');

const HOST = /(twitter\.com|x\.com|t\.co)\//i;

cmd({
    pattern: 'twitter',
    name: 'twitter',
    alias: ['x', 'xdl', 'twdl', 'twitterdl'],
    category: 'Download',
    desc: 'Download a Twitter/X video — twitter <link>',
    filename: __filename
}, async (sock, m) => {
    const url = urlFrom(m, HOST);
    if (!url) return m.reply(`🐦 *Usage:* ${m.prefix}twitter <tweet link>`);

    await m.react('🔎').catch(() => {});
    let media;
    try {
        media = await resolveTwitter(url);
    } catch (e) {
        await m.react('❌').catch(() => {});
        return m.reply(`❌ Could not fetch a video from that tweet.\n\n_${String(e.message).slice(0, 300)}_`);
    }

    const caption = `🐦 *${media.title}*\n\n🎞️ ${media.quality}` + (media.duration ? `   ⏱️ ${media.duration}` : '');

    try {
        await m.react('⬇️').catch(() => {});
        await sendMedia(sock, m, { link: media.link, kind: 'video', caption, fileName: `${safeName(media.title, 'twitter')}.mp4` });
        await m.react('✅').catch(() => {});
    } catch (e) {
        await m.react('❌').catch(() => {});
        await m.reply(`❌ Failed to send the video: ${e.message}`);
    }
});
