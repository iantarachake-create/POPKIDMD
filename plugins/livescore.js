'use strict';

// Live scores and today's matches.   .livescore epl   |   .live nba

const { cmd } = require('../arslan');
const { resolveLeague, leagueHelp, getScoreboard, getFixtures, formatMatch } = require('../lib/sportsApi');

cmd({
    pattern: 'livescore',
    name: 'livescore',
    alias: ['scores', 'score', 'live'],
    category: 'Sports',
    desc: "Live scores and today's matches — livescore <league>",
    filename: __filename
}, async (sock, m) => {
    const league = resolveLeague((m.text || '').trim());
    if (!league) {
        return m.reply(`⚽ Unknown league. Try one of these:\n\n${leagueHelp()}\n\nExample: ${m.prefix}livescore epl`);
    }

    await m.react('⌛').catch(() => {});

    try {
        const matches = await getScoreboard(league);

        if (!matches.length) {
            const next = await getFixtures(league);
            let body = `📺 *${league.name}*\n\nNo matches today.`;
            if (next.length) body += `\n\n*Next up:*\n${next.slice(0, 5).map(formatMatch).join('\n')}`;
            await m.reply(body);
            return m.react('✅').catch(() => {});
        }

        const order = { in: 0, pre: 1, post: 2 };
        matches.sort((a, b) => (order[a.state] ?? 1) - (order[b.state] ?? 1));

        await m.reply(`📺 *${league.name} — Live & Today*\n\n${matches.slice(0, 15).map(formatMatch).join('\n')}`);
        await m.react('✅').catch(() => {});
    } catch (e) {
        console.error('livescore error:', e);
        await m.react('❌').catch(() => {});
        await m.reply('❌ Scores are unreachable right now. Try again in a bit.');
    }
});
