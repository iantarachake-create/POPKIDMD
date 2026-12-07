'use strict';

const { cmd } = require('../arslan');
const config = require('../lib/config');

const REPO_URL = 'https://github.com/popkidultra/POPKID-BOT';
const API_URL = 'https://api.github.com/repos/popkidultra/POPKID-BOT';

// cache so we don't hit the GitHub rate limit
let cache = { at: 0, data: null };
const TTL = 2 * 60 * 1000;

async function getRepoStats() {
    if (cache.data && Date.now() - cache.at < TTL) return cache.data;

    const headers = { 'User-Agent': 'POPKID-MD', Accept: 'application/vnd.github+json' };
    const token = process.env.GITHUB_TOKEN || process.env.UPDATE_TOKEN;
    if (token) headers.Authorization = `Bearer ${token}`;

    const res = await fetch(API_URL, { headers, signal: AbortSignal.timeout(15000) });
    if (!res.ok) throw new Error(`GitHub HTTP ${res.status}`);
    const j = await res.json();

    const data = {
        stars: j.stargazers_count,
        forks: j.forks_count,
        watchers: j.subscribers_count,
        issues: j.open_issues_count,
        updated: j.pushed_at,
    };
    cache = { at: Date.now(), data };
    return data;
}

cmd({
    pattern: 'repo',
    name: 'repo',
    alias: ['sc', 'script', 'source', 'github'],
    category: 'General',
    desc: 'Show the bot repository, stars and forks',
    filename: __filename
}, async (sock, m) => {
    let stats = null;
    try {
        stats = await getRepoStats();
    } catch (_) { /* fall back to a message without numbers */ }

    const fmt = (n) => (typeof n === 'number' ? n.toLocaleString('en-US') : 'N/A');

    const text =
        `╭━━━〔 *${config.botName} REPO* 〕━⬣\n` +
        `┃ 📦 *Repository* : POPKID-BOT\n` +
        `┃ ⭐ *Stars* : ${stats ? fmt(stats.stars) : 'N/A'}\n` +
        `┃ 🍴 *Forks* : ${stats ? fmt(stats.forks) : 'N/A'}\n` +
        (stats && typeof stats.watchers === 'number' ? `┃ 👀 *Watchers* : ${fmt(stats.watchers)}\n` : '') +
        `┃ 🔗 ${REPO_URL}\n` +
        `╰━━━━━━━━━━━━━━⬣\n\n` +
        `🍴 *Fork* the repo and deploy your own bot!\n` +
        `⭐ Don't forget to *Star* it — it really supports the project.\n\n` +
        `> *${config.botName}*`;

    await m.reply(text);
});
