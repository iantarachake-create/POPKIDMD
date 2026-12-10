'use strict';

// Recent results.   .results epl   |   .results laliga   |   .results nba

const { cmd } = require('../arslan');
const { resolveLeague, leagueHelp, getResults, formatMatch } = require('../lib/sportsApi');

cmd({
    pattern: 'results',
    name: 'results',
    alias: ['result', 'lastresults'],
    category: 'Sports',
    desc: 'Recent results — results <league>',
    filename: __filename
}, async (sock, m) => {
    const league = resolveLeague((m.text || '').trim());
    if (!league) {
        return m.reply(`⚽ Unknown league. Try one of these:\n\n${leagueHelp()}\n\nExample: ${m.prefix}results laliga`);
    }

    await m.react('⌛').catch(() => {});

    try {
        const matches = await getResults(league);
        if (!matches.length) {
            await m.react('❌').catch(() => {});
            return m.reply(`❌ No recent ${league.name} results found.`);
        }

        const lines = matches.slice(0, 12).map(formatMatch).join('\n');
        await m.reply(`📋 *${league.name} — Results*\n\n${lines}`);
        await m.react('✅').catch(() => {});
    } catch (e) {
        console.error('results error:', e);
        await m.react('❌').catch(() => {});
        await m.reply('❌ Results are unreachable right now. Try again in a bit.');
    }
});
