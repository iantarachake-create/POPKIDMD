'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const { cmd } = require('../arslan');
const { getAnime } = require('../lib/toxicapi');
const { download } = require('../lib/ytdl');

/** gif -> mp4 with the system ffmpeg (so WhatsApp plays it as a looping gif). Returns null if ffmpeg is missing/fails. */
function gifToMp4(gifBuffer) {
    return new Promise((resolve) => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'anime-'));
        const input = path.join(dir, 'in.gif');
        const output = path.join(dir, 'out.mp4');
        const done = (value) => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) { /* ignore */ } resolve(value); };
        try { fs.writeFileSync(input, gifBuffer); } catch (_) { return done(null); }
        execFile('ffmpeg', ['-y', '-i', input, '-movflags', 'faststart', '-pix_fmt', 'yuv420p',
            '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2', output], { timeout: 40000 }, (err) => {
            if (err) return done(null);
            try { done(fs.readFileSync(output)); } catch (_) { done(null); }
        });
    });
}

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
        const buffer = await download(url, { minBytes: 500 });   // fetched by the bot itself (browser headers)

        if (/\.gif($|\?)/i.test(url)) {
            const mp4 = await gifToMp4(buffer);
            if (mp4) {
                await sock.sendMessage(m.chat, { video: mp4, gifPlayback: true, caption }, { quoted: m.raw });
            } else {
                // no ffmpeg on this host: send the gif as an image file
                await sock.sendMessage(m.chat, { image: buffer, mimetype: 'image/gif', caption }, { quoted: m.raw });
            }
        } else {
            await sock.sendMessage(m.chat, { image: buffer, caption }, { quoted: m.raw });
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
