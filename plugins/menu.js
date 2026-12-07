'use strict';

const { cmd, listCommands, findCommand } = require('../arslan');
const config = require('../lib/config');
const { runtime, formatBytes, localTime } = require('../lib/utils');

const ORDER = ['general', 'owner', 'group', 'tools', 'fun'];
const ICONS = {
    general: '⚙️', owner: '👑', group: '👥', tools: '🧰', fun: '🎮',
    download: '📥', downloader: '📥', search: '🔎', ai: '🤖', media: '🎞️',
    converter: '🔄', games: '🕹️', other: '📁'
};

/** Reads the live command registry, so any new plugin shows up automatically. */
function buildCategories() {
    const map = new Map();
    for (const c of listCommands()) {
        if (c.hidden) continue;
        const key = c.category.toLowerCase();
        if (!map.has(key)) map.set(key, { title: c.category, items: [] });
        map.get(key).items.push(c);
    }
    const rank = (k) => (ORDER.includes(k) ? ORDER.indexOf(k) : ORDER.length);
    return [...map.entries()]
        .sort((a, b) => rank(a[0]) - rank(b[0]) || a[0].localeCompare(b[0]))
        .map(([key, v]) => ({ key, title: v.title, items: v.items.sort((a, b) => a.pattern.localeCompare(b.pattern)) }));
}

cmd({
    pattern: 'menu',
    name: 'menu',
    alias: ['help', 'commands', 'allmenu', 'list'],
    category: 'General',
    desc: 'Show all commands (auto-generated)',
    filename: __filename
}, async (sock, m) => {
    const p = m.prefix;
    const cats = buildCategories();
    const query = (m.args[0] || '').toLowerCase();

    // .menu <command>  → command details
    if (query) {
        const c = findCommand(query);
        if (c) {
            return m.reply(
                `╭──〔 *${p}${c.pattern}* 〕\n` +
                `│ 📝 ${c.desc}\n` +
                `│ 📂 Category: ${c.category}\n` +
                (c.alias.length ? `│ 🔁 Alias: ${c.alias.map((a) => p + a).join(', ')}\n` : '') +
                `│ 🔒 Access: ${c.owner ? 'Owner' : c.admin ? 'Group admins' : c.group ? 'Groups' : 'Everyone'}\n` +
                `╰──────────⬣`
            );
        }
        // .menu <category>
        const cat = cats.find((x) => x.key === query);
        if (cat) {
            return m.reply(
                `╭──〔 ${ICONS[cat.key] || ICONS.other} *${cat.title.toUpperCase()}* 〕\n` +
                cat.items.map((c) => `│ ◦ ${p}${c.pattern}`).join('\n') +
                `\n╰──────────⬣`
            );
        }
    }

    const total = cats.reduce((n, c) => n + c.items.length, 0);
    const mem = process.memoryUsage().rss;

    let text =
        `╭━━━〔 *${config.botName}* 〕━━━⬣\n` +
        `┃ 👋 Hello, *${m.pushName || 'User'}*\n` +
        `┃ 🔰 Prefix : ${config.prefixes[0] || 'none'}\n` +
        `┃ 🌐 Mode : ${config.mode}\n` +
        `┃ ⏱️ Uptime : ${runtime(process.uptime())}\n` +
        `┃ 💾 RAM : ${formatBytes(mem)}\n` +
        `┃ 📦 Commands : ${total}\n` +
        `┃ 🕒 Time : ${localTime()}\n` +
        `╰━━━━━━━━━━━━━━━━⬣\n`;

    for (const c of cats) {
        text += `\n╭──〔 ${ICONS[c.key] || ICONS.other} *${c.title.toUpperCase()}* 〕\n`;
        text += c.items.map((x) => `│ ◦ ${p}${x.pattern}`).join('\n');
        text += `\n╰──────────⬣\n`;
    }
    text += `\n_Tip: ${p}menu <command> for details_\n> *${config.botName}*`;

    await m.reply(text);
});
