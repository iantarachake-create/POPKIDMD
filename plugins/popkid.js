'use strict';

const { cmd, listCommands } = require('../arslan');
const config = require('../lib/config');
const { runtime, localTime } = require('../lib/utils');

const DEV = {
    name: 'Popkid',
    number: '254111385747',
    city: 'Nairobi',
    area: 'Umoja',
    country: 'Kenya'
};
const REPO_URL = 'https://github.com/popkidultra/POPKID-BOT';

cmd({
    pattern: 'popkid',
    name: 'popkid',
    alias: ['about', 'popkidmd'],
    category: 'General',
    desc: 'About the bot and its developer',
    filename: __filename
}, async (sock, m) => {
    const text =
        `╭━━━〔 ⚡ *${config.botName}* 〕━━━⬣\n` +
        `┃ 🤖 Multi-device WhatsApp bot\n` +
        `┃ 📦 Commands : ${listCommands().length}\n` +
        `┃ 🔰 Prefix : ${m.prefix || 'none'}\n` +
        `┃ 🌐 Mode : ${config.mode}\n` +
        `┃ ⏱️ Uptime : ${runtime(process.uptime())}\n` +
        `┃ 🕒 Time : ${localTime()}\n` +
        `╰━━━━━━━━━━━━━━━━⬣\n\n` +
        `╭━━━〔 👑 *DEVELOPER* 〕━━━⬣\n` +
        `┃ 👤 ${DEV.name}\n` +
        `┃ 📍 ${DEV.city}, ${DEV.area} — ${DEV.country}\n` +
        `┃ 📞 +${DEV.number}\n` +
        `┃ 💬 https://wa.me/${DEV.number}\n` +
        `╰━━━━━━━━━━━━━━━━⬣\n\n` +
        `🍴 *Fork* & ⭐ *Star* the repo:\n${REPO_URL}\n\n` +
        `_Type ${m.prefix}menu to see all commands._\n\n` +
        `> *${config.botName}*`;

    await m.reply(text);
});
