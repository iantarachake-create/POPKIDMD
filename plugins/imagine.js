'use strict';

// Generate an AI image from text (self-contained).
//   .imagine <describe the picture>
//   e.g.  .imagine anime girl purple hair cyberpunk

const { cmd } = require('../arslan');

const NYX_BASE = 'https://apis.nyxtechs.net';
const NYX_KEY = process.env.NYX_API_KEY || 'nyxapis';
const SIZE = 1024;

async function generateImage(prompt, timeout = 90000) {
    // 1) ask the API for the image link
    const qs = new URLSearchParams({
        apikey: NYX_KEY,
        prompt,
        width: String(SIZE),
        height: String(SIZE)
    }).toString();

    const res = await fetch(`${NYX_BASE}/api/ai/image?${qs}`, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(30000)
    });

    const text = await res.text();
    let data;
    try {
        data = JSON.parse(text);
    } catch {
        throw new Error(`Image API invalid JSON (HTTP ${res.status})`);
    }
    if (!res.ok || data?.success === false) {
        throw new Error(data?.error || `Image API HTTP ${res.status}`);
    }

    const link = data?.image_url;
    if (!link || !/^https?:\/\//i.test(link)) throw new Error('No image link returned');

    // 2) download the picture
    const img = await fetch(link, { signal: AbortSignal.timeout(timeout) });
    if (!img.ok) throw new Error(`Image download failed (HTTP ${img.status})`);
    const type = img.headers.get('content-type') || '';
    if (!type.startsWith('image/')) throw new Error('Image host did not return a picture');

    const buffer = Buffer.from(await img.arrayBuffer());
    if (!buffer.length) throw new Error('Empty image');
    return buffer;
}

cmd({
    pattern: 'imagine',
    name: 'imagine',
    alias: ['aiimage', 'genimage', 'text2img'],
    category: 'AI',
    desc: 'Generate an AI image from text — imagine <prompt>',
    filename: __filename
}, async (sock, m) => {
    const prompt = (m.text || (m.quoted && m.quoted.body) || '').trim();
    if (!prompt) {
        return m.reply(`🎨 *Usage:* ${m.prefix}imagine <describe the picture>\n\nExample: ${m.prefix}imagine anime girl purple hair cyberpunk`);
    }

    await m.react('🎨').catch(() => {});

    try {
        const buffer = await generateImage(prompt);
        await sock.sendMessage(m.chat, {
            image: buffer,
            caption: `🎨 ${prompt.slice(0, 200)}`
        }, { quoted: m.raw });
        await m.react('✅').catch(() => {});
    } catch (e) {
        await m.react('❌').catch(() => {});
        await m.reply(`❌ Image generation failed.\n\n_${String(e.message).slice(0, 300)}_`);
    }
});
