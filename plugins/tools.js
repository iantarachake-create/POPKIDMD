'use strict';

const { cmd } = require('../arslan');
const config = require('../lib/config');
const { jidNum } = require('../lib/utils');

cmd({
    pattern: 'calc',
    name: 'calc',
    alias: ['calculate', 'math'],
    category: 'Tools',
    desc: 'Calculator — e.g. calc 12*(3+4)',
    filename: __filename
}, async (sock, m) => {
    const expr = m.text.replace(/×/g, '*').replace(/÷/g, '/').replace(/\^/g, '**');
    if (!expr) return m.reply(`Usage: ${m.prefix}calc 12*(3+4)`);
    if (!/^[0-9+\-*/().%\s]+$/.test(expr) || expr.length > 100) return m.reply('❌ Only numbers and + - * / % ( ) ^ are allowed.');
    let result;
    try {
        result = Function(`"use strict"; return (${expr})`)();
    } catch (_) {
        return m.reply('❌ Invalid expression.');
    }
    if (typeof result !== 'number' || !Number.isFinite(result)) return m.reply('❌ Invalid result.');
    await m.reply(`🧮 \`${m.text}\` = *${result}*`);
});

cmd({
    pattern: 'time',
    name: 'time',
    alias: ['date'],
    category: 'Tools',
    desc: 'Current time (optional timezone, e.g. time Asia/Tokyo)',
    filename: __filename
}, async (sock, m) => {
    const tz = m.text || config.timezone;
    try {
        const t = new Date().toLocaleString('en-GB', { timeZone: tz, dateStyle: 'full', timeStyle: 'medium' });
        await m.reply(`🕒 *${tz}*\n${t}`);
    } catch (_) {
        await m.reply('❌ Unknown timezone. Example: Africa/Nairobi, Europe/London, Asia/Tokyo');
    }
});

cmd({
    pattern: 'getpp',
    name: 'getpp',
    alias: ['pp'],
    category: 'Tools',
    desc: 'Get a profile picture (reply / mention / number)',
    filename: __filename
}, async (sock, m) => {
    const target = m.getTarget() || m.sender;
    let url;
    try {
        url = await sock.profilePictureUrl(target, 'image');
    } catch (_) {
        return m.reply('❌ No profile picture found (or it is private).');
    }
    await sock.sendMessage(m.chat, { image: { url }, caption: `🖼️ @${jidNum(target)}`, mentions: [target] }, { quoted: m.raw });
});

cmd({
    pattern: 'base64',
    name: 'base64',
    alias: ['b64'],
    category: 'Tools',
    desc: 'Encode / decode base64 — base64 enc|dec <text>',
    filename: __filename
}, async (sock, m) => {
    const mode = (m.args[0] || '').toLowerCase();
    const input = m.args.slice(1).join(' ') || (m.quoted && m.quoted.body) || '';
    if (!['enc', 'dec'].includes(mode) || !input) {
        return m.reply(`Usage:\n${m.prefix}base64 enc hello\n${m.prefix}base64 dec aGVsbG8=`);
    }
    const out = mode === 'enc'
        ? Buffer.from(input, 'utf8').toString('base64')
        : Buffer.from(input, 'base64').toString('utf8');
    await m.reply(out);
});
