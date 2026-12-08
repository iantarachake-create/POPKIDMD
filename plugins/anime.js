'use strict';

const { cmd } = require('../arslan');
const { getAnime } = require('../lib/toxicapi');

// one command per nekos.best category
const TYPES = [
    'neko', 'waifu', 'husbando', 'kitsune',
    'blush', 'smug', 'happy', 'cry', 'dance', 'wave', 'facepalm',
    'pat', 'hug', 'kiss', 'bite', 'poke', 'slap', 'cuddle', 'nom', 'punch', 'tickle', 'yeet', 'bonk'
];

async function sendAnime(sock, m, type) {
    await m.react('⌛').catch(() => {});
    try {
        const { url, name } = await getAnime(type);
        const caption = `🌸 *${type.toUpperCase()}*` + (name ? `\n_${name}_` : '');
        if (/\.gif($|\?)/i.test(url)) {
            // animated reactions: send as a looping video-style gif when possible, else as an image
            await sock.sendMessage(m.chat, { video: { url }, gifPlayback: true, caption }, { quoted: m.raw })
                .catch(() => sock.sendMessage(m.chat, { image: { url }, caption }, { quoted: m.raw }));
        } else {
            await sock.sendMessage(m.chat, { image: { url }, caption }, { quoted: m.raw });
        }
        await m.react('✅').catch(() => {});
    } catch (e) {
        await m.react('❌').catch(() => {});
        await m.reply(`❌ Could not fetch an anime picture.\n\n_${String(e.message).slice(0, 200)}_`);
    }
}

for (const type of TYPES) {
    cmd({
        pattern: type,
        name: type,
        category: 'Anime',
        desc: `Random anime ${type} picture`,
        filename: __filename
    }, (sock, m) => sendAnime(sock, m, type));
}

cmd({
    pattern: 'anime',
    name: 'anime',
    alias: ['animepic', 'randomanime'],
    category: 'Anime',
    desc: 'Random anime picture — anime [type]',
    filename: __filename
}, (sock, m) => {
    const asked = (m.args[0] || '').toLowerCase();
    const type = TYPES.includes(asked) ? asked : TYPES[Math.floor(Math.random() * 4)]; // neko/waifu/husbando/kitsune
    return sendAnime(sock, m, type);
});
