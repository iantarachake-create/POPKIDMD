'use strict';

const { cmd } = require('../arslan');
const { resolveInstagram, urlFrom, sendMedia } = require('../lib/dl');

const HOST = /instagram\.com/i;
const MAX_ITEMS = 10;   // carousels: send at most this many

cmd({
    pattern: 'instagram',
    name: 'instagram',
    alias: ['ig', 'igdl', 'instagramdl', 'insta'],
    category: 'Download',
    desc: 'Download Instagram posts, reels & carousels — ig <link>',
    filename: __filename
}, async (sock, m) => {
    const url = urlFrom(m, HOST);
    if (!url) return m.reply(`📸 *Usage:* ${m.prefix}ig <Instagram link>\n\nWorks with posts, reels and carousels.`);

    await m.react('🔎').catch(() => {});
    let post;
    try {
        post = await resolveInstagram(url);
    } catch (e) {
        await m.react('❌').catch(() => {});
        return m.reply(`❌ Could not fetch that Instagram link (private or unsupported?).\n\n_${String(e.message).slice(0, 300)}_`);
    }

    const caption =
        `📸 *Instagram*\n\n👤 @${post.username}\n` +
        (post.title ? `📝 ${String(post.title).slice(0, 300)}\n` : '') +
        (post.likes ? `❤️ ${post.likes}\n` : '');

    await m.react('⬇️').catch(() => {});
    const items = post.media.slice(0, MAX_ITEMS);
    let sent = 0;
    let lastError = '';

    for (const [i, item] of items.entries()) {
        try {
            await sendMedia(sock, m, {
                link: item.url,
                kind: item.type === 'mp4' ? 'video' : 'image',
                caption: i === 0 ? caption : '',
                fileName: `instagram-${i + 1}.${item.type === 'mp4' ? 'mp4' : 'jpg'}`
            });
            sent++;
        } catch (e) {
            lastError = e.message;
        }
    }

    if (!sent) {
        await m.react('❌').catch(() => {});
        return m.reply(`❌ Failed to send the media: ${lastError}`);
    }
    await m.react('✅').catch(() => {});
});
