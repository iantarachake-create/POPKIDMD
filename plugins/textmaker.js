'use strict';

const fs = require('fs');
const path = require('path');
const { cmd } = require('../arslan');
const { makeEffect } = require('../lib/toxicapi');
const { log } = require('../lib/logger');

// [command, aliases, title]
const EFFECTS = [
    ['glossysilver', ['silverglossy', 'shinysilver', 'silver', 'glossy'], 'GLOSSY SILVER 3D'],
    ['glitchtext', ['glitch3d', 'digitalglitch', 'glitch'], 'DIGITAL GLITCH'],
    ['advancedglow', ['glowtext', 'advglow', 'glow'], 'ADVANCED GLOW'],
    ['neonglitch', ['glitchneon', 'nglit'], 'NEON GLITCH'],
    ['gradienttext', ['gradtext', 'gradient3d', 'gradient'], 'GRADIENT TEXT 3D'],
    ['glowingtext', ['glowing', 'textglow'], 'GLOWING TEXT'],
    ['luxurygold', ['goldluxury', 'luxgold', 'goldtext', 'gold', 'luxury'], 'LUXURY GOLD'],
    ['multicolored', ['multicolor', 'coloredneon', 'multi'], 'MULTICOLORED NEON'],
    ['galaxytext', ['galaxyeffect', 'galaxy'], 'GALAXY WALLPAPER'],
    ['makingneon', ['royalneon', 'royaltext', 'royal'], 'ROYAL NEON TEXT'],
    ['writetext', ['wetglass', 'glastext', 'glass', 'wet'], 'WET GLASS TEXT'],
    ['underwater', ['underwatertext', 'deeptext', 'deep'], '3D UNDERWATER'],
    ['pixelglitch', ['pixeltext', 'pixglitch', 'pixel'], 'PIXEL GLITCH'],
    ['summerbeach', ['beachtext', 'summertext', 'beach', 'summer'], 'SUMMER BEACH'],
    ['papercut', ['papertext', '3dpapercut', 'paper', 'cut'], '3D PAPER CUT'],
    ['cloudtext', ['cloudstext', 'skytext', 'cloud', 'sky'], 'CLOUDS TEXT'],
    ['gradientlogo', ['gradlogo3d', 'gradlogo'], 'GRADIENT LOGO 3D'],
    ['galaxylogo', ['galaxystylelogo', 'glogo'], 'GALAXY STYLE LOGO'],
    ['colorfulneon', ['coloredneons', 'colorfulneons', 'colorful'], 'COLORFUL NEON'],
    ['greenneon', ['neongreen', 'greenlight', 'green'], 'GREEN NEON'],
    ['1917text', ['nineteenseventeen', '1917'], '1917 STYLE'],
    ['texteffect', ['hologram', 'hologramtext'], '3D HOLOGRAM'],
    ['lighteffect', ['lighttext', 'greenlight2', 'light'], 'LIGHT EFFECT'],
    ['bearlogo', ['logomaker3d', 'bear'], 'BEAR LOGO MAKER'],
    ['typography', ['typographytext', 'typotext', 'typo'], 'TYPOGRAPHY TEXT'],
    ['hackerneon', ['hacker', 'cyanneon'], 'HACKER NEON'],
    ['blackpinklogo', ['bpllogo', 'bplogo', 'blackpink'], 'BLACKPINK LOGO'],
    ['blackpinkstyle', ['bpstyle', 'kpopstyle', 'kpop'], 'BLACKPINK STYLE'],
    ['erasertext', ['deletingtext', 'erasetext', 'eraser'], 'ERASER DELETING'],
    ['cartoonstyle', ['cartoontext', 'graffitistyle', 'cartoon', 'graffiti'], 'CARTOON GRAFFITI'],
    ['angelwing', ['angelwings', 'wingtext'], 'ANGEL WING'],
    ['jokerlogo', ['jokeravatar', 'joker'], 'JOKER AVATAR'],
    ['avengerslogo', ['avengers', 'avengerlogo'], 'AVENGERS LOGO 3D'],
    ['wolflogo', ['wolfavatar', 'galaxywolf'], 'WOLF GALAXY LOGO'],
    ['dragonfire', ['firedragon'], 'DRAGON FIRE'],
    ['dragonsteel', ['steeldragon'], 'DRAGON STEEL'],
    ['icetext', ['iceeffect', 'frozen'], 'ICE TEXT'],
    ['halloweenfire', ['halloween', 'firehalloween'], 'HALLOWEEN FIRE'],
    ['blueneon', ['neonblue'], 'BLUE NEON'],
    ['bluelogo', ['blueneonlogo'], 'BLUE NEON LOGO'],
    ['neontext', ['neoneffect', 'neon'], 'NEON TEXT'],
    ['fireworktext', ['firework', 'fireworks'], 'FIREWORK TEXT']
];

// command -> ephoto360 effect page URL (lib/ephoto-effects.json). Effects with an empty URL are not registered.
let URLS = {};
try { URLS = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'lib', 'ephoto-effects.json'), 'utf8')); } catch (_) { /* none yet */ }

const MAX_CHARS = 50;

async function run(sock, m, { url, name, label, input }) {
    const text = (input != null ? input : (m.text || (m.quoted && m.quoted.body) || '')).trim();
    if (!text) return m.reply(`🎨 *${label}*\n\n*Usage:* ${m.prefix}${name} YourText`);
    if (text.length > MAX_CHARS) return m.reply(`❌ Text too long — maximum ${MAX_CHARS} characters.`);

    await m.react('⌛').catch(() => {});
    try {
        const image = await makeEffect(url, text);
        await sock.sendMessage(m.chat, { image, caption: `🎨 *${label}*` }, { quoted: m.raw });
        await m.react('✅').catch(() => {});
    } catch (e) {
        await m.react('❌').catch(() => {});
        await m.reply(`❌ Could not generate the image.\n\n_${String(e.message).slice(0, 200)}_`);
    }
}

let active = 0;
for (const [name, alias, label] of EFFECTS) {
    const url = URLS[name];
    if (!url || !/^https?:\/\//i.test(url)) continue;
    active++;
    cmd({
        pattern: name,
        name,
        alias,
        category: 'Logo',
        desc: `${label} text effect — ${name} <text>`,
        filename: __filename
    }, (sock, m) => run(sock, m, { url, name, label }));
}

// Works right away with ANY ephoto360.com effect page:  .ephoto <effect link> <text>
cmd({
    pattern: 'ephoto',
    name: 'ephoto',
    alias: ['ephoto360', 'logo'],
    category: 'Logo',
    desc: 'Make a logo from any ephoto360 effect link — ephoto <link> <text>',
    filename: __filename
}, async (sock, m) => {
    const [url, ...rest] = (m.text || '').trim().split(/\s+/);
    if (!/^https:\/\/([a-z]+\.)?ephoto360\.com\//i.test(url || '') || !rest.length) {
        return m.reply(`🎨 *Usage:* ${m.prefix}ephoto <ephoto360 effect link> <your text>\n\nExample:\n${m.prefix}ephoto https://en.ephoto360.com/... POPKID`);
    }
    return run(sock, m, { url, name: 'ephoto', label: 'EPHOTO360 LOGO', input: rest.join(' ') });
});

log.info(`[textmaker] ${active}/${EFFECTS.length} effect commands active`);
