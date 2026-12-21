'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { cmd, listCommands, findCommand } = require('../arslan');
const config = require('../lib/config');
const { runtime, localTime, jidNum } = require('../lib/utils');

/* ------------------------------------------------------------------ */
/* design                                                             */
/* ------------------------------------------------------------------ */

const DECOR = '❍';
const SEP = '──────────────━⊷';
const DEVELOPER = 'Dev popkid';
// menu picture: popkid.jpg in the root of the GitHub repo
const LOCAL_IMAGE = path.join(__dirname, '..', 'popkid.jpg');
const GITHUB_IMAGE = 'https://raw.githubusercontent.com/iantarachake-create/POPKIDMD/main/popkid.jpg';
const BACKUP_IMAGE = 'https://i.ibb.co/HDp2DPW7/file-0000000080288211877e7caa0f099fdf.png';

/** Tried in order: MENU_IMAGE env, local popkid.jpg, popkid.jpg on GitHub, old picture. */
function menuImages() {
    const list = [];
    if (process.env.MENU_IMAGE) list.push({ url: process.env.MENU_IMAGE });
    if (fs.existsSync(LOCAL_IMAGE)) list.push({ url: LOCAL_IMAGE });
    list.push({ url: GITHUB_IMAGE }, { url: BACKUP_IMAGE });
    return list;
}

const ORDER = ['general', 'owner', 'group', 'download', 'tools', 'fun'];
const ICONS = {
    general: '⚙️', owner: '👑', group: '👥', tools: '🧰', fun: '🎮', logo: '🎨',
    download: '📥', downloader: '📥', search: '🔎', ai: '🤖', media: '🎞️',
    converter: '🔄', games: '🕹️', other: '📁'
};

/* ------------------------------------------------------------------ */
/* live info                                                          */
/* ------------------------------------------------------------------ */

function hostName() {
    const e = process.env;
    if (e.RENDER || e.RENDER_EXTERNAL_URL) return 'Render';
    if (e.DYNO || e.HEROKU_APP_NAME) return 'Heroku';
    if (e.RAILWAY_ENVIRONMENT || e.RAILWAY_PUBLIC_DOMAIN || e.RAILWAY_PROJECT_ID) return 'Railway';
    if (e.KOYEB_APP_NAME) return 'Koyeb';
    if (e.FLY_APP_NAME) return 'Fly.io';
    if (e.P_SERVER_UUID || e.PTERODACTYL || e.SERVER_PORT) return 'Panel';
    if (e.pm_id !== undefined) return 'VPS (PM2)';
    if (fs.existsSync('/.dockerenv')) return 'Docker';
    if (process.platform === 'win32' || process.platform === 'darwin') return 'Local';
    return 'Panel';
}

function readNum(file) {
    try {
        const v = fs.readFileSync(file, 'utf8').trim();
        return /^\d+$/.test(v) ? Number(v) : null;
    } catch (_) { return null; }
}

/** Memory in use vs the container limit when there is one, otherwise the whole machine. */
function memory() {
    const limit = readNum('/sys/fs/cgroup/memory.max') || readNum('/sys/fs/cgroup/memory/memory.limit_in_bytes');
    const used = readNum('/sys/fs/cgroup/memory.current') || readNum('/sys/fs/cgroup/memory/memory.usage_in_bytes');
    const machine = os.totalmem();
    if (limit && used && limit < machine) return { used, total: limit };
    return { used: machine - os.freemem(), total: machine };
}

function ramBar() {
    const { used, total } = memory();
    const pct = Math.max(0, Math.min(100, Math.round((used / total) * 100)));
    const filled = Math.round(pct / 10);
    return `[${'█'.repeat(filled)}${'░'.repeat(10 - filled)}] ${pct}%`;
}

function speedMs(m) {
    const ts = Number(m.raw && m.raw.messageTimestamp);
    if (ts) {
        const d = Date.now() - ts * 1000;
        if (d >= 0 && d < 60000) return d;
    }
    return Math.max(1, Math.round(Number(process.hrtime.bigint() - (m._t0 || process.hrtime.bigint())) / 1e6));
}

function version() {
    try { return JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8')).version || '1.0.0'; }
    catch (_) { return '1.0.0'; }
}

function ownerLabel(sock) {
    const n = config.owners[0] || jidNum(sock.user && sock.user.id);
    return n ? `+${n}` : 'Unknown';
}

function clock() {
    try {
        const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
            timeZone: config.timezone, weekday: 'short', day: 'numeric', month: 'short',
            year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false
        }).formatToParts(new Date()).map((x) => [x.type, x.value]));
        return `${parts.weekday}, ${parts.day} ${parts.month} ${parts.year}, ${parts.hour}:${parts.minute}`;
    } catch (_) { return localTime(); }
}

/* ------------------------------------------------------------------ */
/* menu building                                                      */
/* ------------------------------------------------------------------ */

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

function header(sock, m, total) {
    return [
        `${DECOR}`,
        SEP,
        `┃ 🧑‍💻 *Owner:* ${ownerLabel(sock)}`,
        `┃ 🛠️ *Prefix:* ${config.prefixes[0] || 'none'}`,
        `┃ 👥 *User:* ${m.pushName || 'User'}`,
        `┃ 💾 *Host:* ${hostName()}`,
        `┃ ⚡ *Speed:* ${speedMs(m)}ms`,
        `┃ 💿 *Ram:* ${ramBar()}`,
        `┃`,
        `┃ 💻 *Version:* ${version()}`,
        `┃ 🛡️ *Mode:* ${config.mode}`,
        `┃ 🕐 *Time:* ${clock()}`,
        `┃ 🌐 *Timezone:* ${config.timezone}`,
        `┃ ⏱️ *Uptime:* ${runtime(process.uptime())}`,
        `┃ 📦 *Commands:* ${total}`,
        `┃ 🥤 *Developer:* ${DEVELOPER}`,
        SEP,
    ].join('\n');
}

const section = (icon, title, lines) =>
    `${DECOR} ${icon} *${title.toUpperCase()}*\n${SEP}\n${lines.join('\n')}\n${SEP}`;

cmd({
    pattern: 'menu',
    name: 'menu',
    alias: ['help', 'commands', 'allmenu', 'list'],
    category: 'General',
    desc: 'Show all commands (auto-generated)',
    filename: __filename
}, async (sock, m) => {
    m._t0 = process.hrtime.bigint();
    const p = m.prefix;
    const cats = buildCategories();
    const query = (m.args[0] || '').toLowerCase();

    if (query) {
        // .menu <command>  → command details
        const c = findCommand(query);
        if (c) {
            return m.reply(
                `${DECOR} *${p}${c.pattern}*\n${SEP}\n` +
                `┃ 📝 *Info:* ${c.desc}\n` +
                `┃ 📂 *Category:* ${c.category}\n` +
                (c.alias.length ? `┃ 🔁 *Alias:* ${c.alias.map((a) => p + a).join(', ')}\n` : '') +
                `┃ 🔒 *Access:* ${c.owner ? 'Owner' : c.admin ? 'Group admins' : c.group ? 'Groups' : 'Everyone'}\n` +
                SEP
            );
        }
        // .menu <category>
        const cat = cats.find((x) => x.key === query);
        if (cat) {
            return m.reply(section(ICONS[cat.key] || ICONS.other, cat.title, cat.items.map((c) => `┃ ◦ ${p}${c.pattern}`)));
        }
    }

    const total = cats.reduce((n, c) => n + c.items.length, 0);

    const blocks = [header(sock, m, total)];
    for (const c of cats) {
        blocks.push(section(ICONS[c.key] || ICONS.other, c.title, c.items.map((x) => `┃ ◦ ${p}${x.pattern}`)));
    }
    blocks.push(`> *${config.botName}*`);

    const caption = blocks.join('\n\n');

    // main menu goes out as an image with the menu as its caption; falls back to plain text
    for (const image of menuImages()) {
        try {
            return await sock.sendMessage(m.chat, { image, caption }, { quoted: m.raw });
        } catch (_) { /* try the next picture */ }
    }
    await m.reply(caption);
});
