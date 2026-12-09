'use strict';

const { cmd } = require('../arslan');
const { getAI } = require('../lib/popkidapi');

cmd({
    pattern: 'ai',
    name: 'ai',
    alias: ['gpt', 'chatgpt', 'claude', 'deepseek'],
    category: 'AI',
    desc: 'Ask the AI anything — ai <question>',
    filename: __filename
}, async (sock, m) => {
    const query = (m.text || (m.quoted && m.quoted.body) || '').trim();
    if (!query) return m.reply(`🤖 *Usage:* ${m.prefix}ai <your question>\n\nExample: ${m.prefix}ai explain what an API is`);

    await m.react('🤖').catch(() => {});
    try {
        const answer = await getAI(query);
        await m.reply(answer);
        await m.react('✅').catch(() => {});
    } catch (e) {
        await m.react('❌').catch(() => {});
        await m.reply(`❌ The AI is not responding right now. Try again in a moment.\n\n_${String(e.message).slice(0, 200)}_`);
    }
});
