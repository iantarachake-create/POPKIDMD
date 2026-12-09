'use strict';

// Logo / text-effect commands — e.g. ".glitch Popkid"
// Every effect is one line in the EFFECTS list below. Add more from https://en.ephoto360.com

const { cmd } = require('../arslan');
const { makeEffect } = require('../lib/popkidapi');
const config = require('../lib/config');

const E = 'https://en.ephoto360.com/';

const EFFECTS = [
    { name: 'glitch',      alias: ['glitchtext', 'digitalglitch'],   title: 'Digital Glitch',  url: E + 'create-digital-glitch-text-effects-online-767.html' },
    { name: 'neonglitch',  alias: ['glitchneon'],                    title: 'Neon Glitch',     url: E + 'create-impressive-neon-glitch-text-effects-online-768.html' },
    { name: 'pixelglitch', alias: ['pixel'],                         title: 'Pixel Glitch',    url: E + 'create-pixel-glitch-text-effect-online-769.html' },
    { name: 'advancedglow', alias: ['glow', 'advglow'],              title: 'Advanced Glow',   url: E + 'advanced-glow-effects-74.html' },
    { name: 'glowingtext', alias: ['glowing'],                       title: 'Glowing Text',    url: E + 'create-glowing-text-effects-online-706.html' },
    { name: 'neon',        alias: ['neontext', 'neonlight'],         title: 'Neon Light',      url: E + 'neon-light-text-effect-online-879.html' },
    { name: 'galaxyneon',  alias: ['makingneon', 'galaxy'],          title: 'Galaxy Neon',     url: E + 'making-neon-light-text-effect-with-galaxy-style-521.html' },
    { name: 'hacker',      alias: ['hackerneon', 'cyanneon'],        title: 'Hacker Neon',     url: E + 'create-anonymous-hacker-avatars-cyan-neon-677.html' },
    { name: 'blackpink',   alias: ['bplogo', 'kpop'],                title: 'Blackpink',       url: E + 'online-blackpink-style-logo-maker-effect-711.html' },
    { name: 'wetglass',    alias: ['glass', 'writetext'],            title: 'Wet Glass',       url: E + 'write-text-on-wet-glass-online-589.html' },
    { name: 'foggyglass',  alias: ['fog', 'handwritten'],            title: 'Foggy Glass',     url: E + 'handwritten-text-on-foggy-glass-online-680.html' },
    { name: 'underwater',  alias: ['deep'],                          title: '3D Underwater',   url: E + '3d-underwater-text-effect-online-682.html' },
    { name: 'papercut',    alias: ['paper'],                         title: '3D Paper Cut',    url: E + 'multicolor-3d-paper-cut-style-text-effect-658.html' },
    { name: 'typography',  alias: ['typo'],                          title: 'Typography',      url: E + 'create-typography-text-effect-on-pavement-online-774.html' },
    { name: '1917',        alias: ['text1917'],                      title: '1917 Style',      url: E + '1917-style-text-effect-523.html' },
    { name: 'royal',       alias: ['royaltext'],                     title: 'Royal Text',      url: E + 'royal-text-effect-online-free-471.html' },
    { name: 'hologram',    alias: ['3dhologram'],                    title: '3D Hologram',     url: E + 'free-create-a-3d-hologram-text-effect-441.html' },
    { name: 'watercolor',  alias: ['watercolortext'],                title: 'Watercolor',      url: E + 'create-a-watercolor-text-effect-online-655.html' },
];

for (const fx of EFFECTS) {
    cmd({
        pattern: fx.name,
        name: fx.name,
        alias: fx.alias,
        category: 'Logo',
        desc: `${fx.title} logo — ${fx.name} <text>`,
        filename: __filename
    }, async (sock, m) => {
        const text = (m.text || (m.quoted && m.quoted.body) || '').trim();
        if (!text) return m.reply(`🎨 *Usage:* ${m.prefix}${fx.name} <text>\n\nExample: ${m.prefix}${fx.name} Popkid`);
        if (text.length > 30) return m.reply('❌ Text is too long (max 30 characters).');

        await m.react('⏳').catch(() => {});
        try {
            const image = await makeEffect(fx.url, text);
            await sock.sendMessage(m.chat, { image, caption: `🎨 *${fx.title}*\n> ${config.botName}` }, { quoted: m.raw });
            await m.react('✅').catch(() => {});
        } catch (e) {
            await m.react('❌').catch(() => {});
            await m.reply(`❌ Could not make the logo right now. Try again in a moment.\n\n_${String(e.message).slice(0, 150)}_`);
        }
    });
}

cmd({
    pattern: 'logo',
    name: 'logo',
    alias: ['logos', 'logolist'],
    category: 'Logo',
    desc: 'List all logo effects',
    filename: __filename
}, async (sock, m) => {
    const lines = EFFECTS.map((fx) => `• ${m.prefix}${fx.name}`).join('\n');
    await m.reply(`🎨 *Logo effects*\n\n${lines}\n\nUse: ${m.prefix}<effect> <your text>`);
});
