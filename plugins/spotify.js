'use strict';

const { cmd } = require('../arslan');
const { resolveSpotify, sendMedia, safeName } = require('../lib/dl');

cmd({
    pattern: 'spotify',
    name: 'spotify',
    alias: ['spdl', 'spotifydl'],
    category: 'Download',
    desc: 'Download a Spotify track — spotify <song name or link>',
    filename: __filename
}, async (sock, m) => {
    const query = (m.text || (m.quoted && m.quoted.body) || '').trim();
    if (!query) return m.reply(`🎧 *Usage:* ${m.prefix}spotify <song name or Spotify link>\n\nExample: ${m.prefix}spotify Burna Boy Last Last`);

    await m.react('🔎').catch(() => {});
    let media;
    try {
        media = await resolveSpotify(query);
    } catch (e) {
        await m.react('❌').catch(() => {});
        return m.reply(`❌ Could not find or fetch that track.\n\n_${String(e.message).slice(0, 300)}_`);
    }

    const caption =
        `🎧 *${media.title}*\n\n` +
        (media.artist ? `👤 ${media.artist}\n` : '') +
        `📡 ${media.provider}`;

    try {
        await m.react('⬇️').catch(() => {});
        if (media.thumbnail) {
            await sock.sendMessage(m.chat, { image: { url: media.thumbnail }, caption }, { quoted: m.raw }).catch(() => m.reply(caption));
        } else {
            await m.reply(caption);
        }
        await sendMedia(sock, m, { link: media.link, kind: 'audio', referer: media.referer, fileName: `${safeName(media.title, 'spotify')}.mp3` });
        await m.react('✅').catch(() => {});
    } catch (e) {
        await m.react('❌').catch(() => {});
        await m.reply(`❌ Failed to send the audio: ${e.message}`);
    }
});
