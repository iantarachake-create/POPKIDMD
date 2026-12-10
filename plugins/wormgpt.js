'use strict';

// Chat with WormGPT (self-contained).
//   .wormgpt <question>

const { cmd } = require('../arslan');

const NYX_BASE = 'https://apis.nyxtechs.net';
const NYX_KEY = process.env.NYX_API_KEY || 'nyxapis';
const MAX_CHARS = 60000;

async function askWormgpt(prompt, timeout = 60000) {
    const qs = new URLSearchParams({ apikey: NYX_KEY, prompt }).toString();
    const res = await fetch(`${NYX_BASE}/api/ai/wormgpt?${qs}`, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(timeout)
    });

    const text = await res.text();
    let data;
    try {
        data = JSON.parse(text);
    } catch {
        throw new Error(`WormGPT API invalid JSON (HTTP ${res.status})`);
    }

    if (!res.ok || data?.success === false) {
        throw new Error(data?.error || `WormGPT API HTTP ${res.status}`);
    }

    const reply = (data?.response || '').trim();
    if (!reply) throw new Error('Empty response');
    return reply;
}

cmd({
    pattern: 'wormgpt',
    name: 'wormgpt',
    alias: ['worm', 'wgpt'],
    category: 'AI',
    desc: 'Chat with WormGPT — wormgpt <question>',
    filename: __filename
}, async (sock, m) => {
    const prompt = (m.text || (m.quoted && m.quoted.body) || '').trim();
    if (!prompt) {
        return m.reply(`🐛 *Usage:* ${m.prefix}wormgpt <your question>\n\nExample: ${m.prefix}wormgpt How do hackers work`);
    }

    await m.react('🐛').catch(() => {});

    try {
        let reply = await askWormgpt(prompt);
        if (reply.length > MAX_CHARS) reply = reply.slice(0, MAX_CHARS) + '…';

        await m.reply(reply);
        await m.react('✅').catch(() => {});
    } catch (e) {
        await m.react('❌').catch(() => {});
        await m.reply(`❌ WormGPT failed.\n\n_${String(e.message).slice(0, 300)}_`);
    }
});
