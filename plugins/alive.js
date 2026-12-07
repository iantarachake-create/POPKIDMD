'use strict';

const { cmd, listCommands } = require('../arslan');
const config = require('../lib/config');
const { runtime, formatBytes, localTime } = require('../lib/utils');

cmd({
    pattern: 'alive',
    name: 'alive',
    alias: ['status', 'bot'],
    category: 'General',
    desc: 'Check if the bot is online',
    filename: __filename
}, async (sock, m) => {
    await m.reply(
        `🟢 *${config.botName} IS ALIVE*\n\n` +
        `⏱️ Uptime : ${runtime(process.uptime())}\n` +
        `🌐 Mode : ${config.mode}\n` +
        `🔰 Prefix : ${m.prefix || 'none'}\n` +
        `📦 Commands : ${listCommands().length}\n` +
        `🕒 Time : ${localTime()}`
    );
});

cmd({
    pattern: 'runtime',
    name: 'runtime',
    alias: ['uptime'],
    category: 'General',
    desc: 'Show how long the bot has been running',
    filename: __filename
}, async (sock, m) => {
    await m.reply(`⏱️ *Uptime:* ${runtime(process.uptime())}`);
});

cmd({
    pattern: 'botinfo',
    name: 'botinfo',
    alias: ['info', 'sysinfo'],
    category: 'General',
    desc: 'Bot and server information',
    filename: __filename
}, async (sock, m) => {
    const mem = process.memoryUsage();
    await m.reply(
        `🤖 *${config.botName} INFO*\n\n` +
        `• Node.js : ${process.version}\n` +
        `• Platform : ${process.platform} (${process.arch})\n` +
        `• RAM (rss) : ${formatBytes(mem.rss)}\n` +
        `• Heap : ${formatBytes(mem.heapUsed)} / ${formatBytes(mem.heapTotal)}\n` +
        `• Uptime : ${runtime(process.uptime())}\n` +
        `• Commands : ${listCommands().length}\n` +
        `• Timezone : ${config.timezone}`
    );
});
