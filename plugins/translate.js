'use strict';

// Translate text (self-contained).
//   .translate <to> <text>           e.g.  .translate es Hello, how are you?
//   .translate <from>><to> <text>    e.g.  .translate en>es Hello, how are you?
//   Reply to a message with  .translate es  to translate that message.

const { cmd } = require('../arslan');

const NYX_BASE = 'https://apis.nyxtechs.net';
const NYX_KEY = process.env.NYX_API_KEY || 'nyxapis';

async function translateText(text, from, to, timeout = 30000) {
    const qs = new URLSearchParams({ apikey: NYX_KEY, text, from, to }).toString();
    const res = await fetch(`${NYX_BASE}/api/ai/translate?${qs}`, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(timeout)
    });

    const raw = await res.text();
    let data;
    try {
        data = JSON.parse(raw);
    } catch {
        throw new Error(`Translate API invalid JSON (HTTP ${res.status})`);
    }

    if (!res.ok || data?.success === false) {
        throw new Error(data?.error || `Translate API HTTP ${res.status}`);
    }

    const translated = (data?.translated || '').trim();
    if (!translated) throw new Error('Empty translation');
    return { translated, from: data.from || from, to: data.to || to };
}

cmd({
    pattern: 'translate',
    name: 'translate',
    alias: ['tr', 'trt', 'tl'],
    category: 'Tools',
    desc: 'Translate text — translate <lang> <text>',
    filename: __filename
}, async (sock, m) => {
    const usage =
        `🌍 *Usage:* ${m.prefix}translate <language code> <text>\n\n` +
        `Example: ${m.prefix}translate es Hello, how are you?\n` +
        `Set source too: ${m.prefix}translate en>es Hello\n` +
        `Or reply to a message: ${m.prefix}translate es\n\n` +
        `_Codes: en, es, fr, de, pt, ar, sw, hi, ru, zh, ja ..._`;

    const input = (m.text || '').trim();
    const match = input.match(/^([a-z]{2,3}(?:-[a-z]{2,4})?)(?:\s*>\s*([a-z]{2,3}(?:-[a-z]{2,4})?))?(?:\s+([\s\S]+))?$/i);
    if (!match) return m.reply(usage);

    // "en>es text" → from=en,to=es   |   "es text" → from=auto,to=es
    const from = match[2] ? match[1].toLowerCase() : 'auto';
    const to = (match[2] || match[1]).toLowerCase();
    const text = (match[3] || (m.quoted && m.quoted.body) || '').trim();
    if (!text) return m.reply(usage);

    await m.react('🌍').catch(() => {});

    try {
        const res = await translateText(text, from, to);
        await m.reply(`🌍 *Translation* (${res.from} → ${res.to})\n\n${res.translated}`);
        await m.react('✅').catch(() => {});
    } catch (e) {
        await m.react('❌').catch(() => {});
        await m.reply(`❌ Translation failed.\n\n_${String(e.message).slice(0, 300)}_`);
    }
});
