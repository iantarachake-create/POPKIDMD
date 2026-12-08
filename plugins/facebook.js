'use strict';

const { cmd } = require('../arslan');
const { resolveFacebook, urlFrom, sendMedia, safeName } = require('../lib/dl');

const HOST = /(facebook\.com|fb\.watch|fb\.com)/i;

cmd({
    pattern: 'facebook',
    name: 'facebook',
    alias: ['fb', 'fbdl', 'facebookdl'],
    category: 'Download',
    desc: 'Download a Facebook video — fb <link>',
    filename: __filename
}, async (sock, m) => {
    const url = urlFrom(m, HOST);
    if (!url) return m.reply(`📘 *Usage:* ${m.prefix}fb <Facebook video link>`);

    await m.react('🔎').catch(() => {});
    let media;
    try {
        media = await resolveFacebook(url);
    } catch (e) {
        await m.react('❌').catch(() => {});
        return m.reply(`❌ Could not fetch that Facebook video (private or unsupported?).\n\n_${String(e.message).slice(0, 300)}_`);
    }

    const caption = `📘 *${media.title}*\n` + (media.duration ? `\n⏱️ ${media.duration}\n` : '');

    try {
        await m.react('⬇️').catch(() => {});
        await sendMedia(sock, m, { link: media.link, kind: 'video', caption, fileName: `${safeName(media.title, 'facebook')}.mp4` });
        await m.react('✅').catch(() => {});
    } catch (e) {
        await m.react('❌').catch(() => {});
        await m.reply(`❌ Failed to send the video: ${e.message}`);
    }
});
