'use strict';

const { cmd } = require('../arslan');
const { resolveYoutubeAudio, mediaBuffer, verifyLink } = require('../lib/ytdl');
const { nyxPlay } = require('../lib/nyxApi');

const MAX_BYTES = 100 * 1024 * 1024;

const safeName = (s) => String(s || 'audio').replace(/[\\/:*?"<>|\n\r]+/g, ' ').trim().slice(0, 80) || 'audio';

cmd({
    pattern: 'play',
    name: 'play',
    alias: ['song', 'music', 'yta'],
    category: 'Download',
    desc: 'Play a song from YouTube — play <name or link>',
    filename: __filename
}, async (sock, m) => {
    const query = m.text || (m.quoted && m.quoted.body) || '';
    if (!query) return m.reply(`🎵 *Usage:* ${m.prefix}play <song name or YouTube link>\n\nExample: ${m.prefix}play burna boy last last`);

    await m.react('🔎').catch(() => {});

    let media;
    try {
        try {
            media = await nyxPlay(query);
            await verifyLink(media.link);
        } catch (_) {
            media = await resolveYoutubeAudio(query);
        }
    } catch (e) {
        await m.react('❌').catch(() => {});
        return m.reply(`❌ Could not find or fetch that song.\n\n_${String(e.message).slice(0, 300)}_`);
    }

    // info card
    const caption =
        `🎵 *${media.title || 'Unknown title'}*\n\n` +
        (media.channel ? `👤 ${media.channel}\n` : '') +
        (media.duration ? `⏱️ ${media.duration}\n` : '') +
        (media.videoUrl ? `🔗 ${media.videoUrl}\n` : '') +
        `\n⏳ _Sending audio..._`;
    try {
        if (media.thumbnail) await sock.sendMessage(m.chat, { image: { url: media.thumbnail }, caption }, { quoted: m.raw });
        else await m.reply(caption);
    } catch (_) {
        await m.reply(caption).catch(() => {});
    }

    // audio
    try {
        await m.react('⬇️').catch(() => {});
        const buffer = await mediaBuffer(media);
        if (buffer.length > MAX_BYTES) throw new Error('file is too large for WhatsApp');
        await sock.sendMessage(m.chat, {
            audio: buffer,
            mimetype: 'audio/mpeg',
            fileName: `${safeName(media.title)}.mp3`
        }, { quoted: m.raw });
        await m.react('✅').catch(() => {});
    } catch (e) {
        await m.react('❌').catch(() => {});
        await m.reply(`❌ Failed to send the audio: ${e.message}`);
    }
});
