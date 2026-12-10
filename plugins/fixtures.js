'use strict';

// Upcoming fixtures.   .fixtures epl   |   .fixtures kpl

const { cmd } = require('../arslan');
const { resolveLeague, leagueHelp, getFixtures, formatMatch } = require('../lib/sportsApi');

cmd({
    pattern: 'fixtures',
    name: 'fixtures',
    alias: ['fixture', 'upcoming', 'nextmatches'],
    category: 'Sports',
    desc: 'Upcoming fixtures — fixtures <league>',
    filename: __filename
}, async (sock, m) => {
    const league = resolveLeague((m.text || '').trim());
    if (!league) {
        return m.reply(`⚽ Unknown league. Try one of these:\n\n${leagueHelp()}\n\nExample: ${m.prefix}fixtures kpl`);
    }

    await m.react('⌛').catch(() => {});

    try {
        const matches = await getFixtures(league);
        if (!matches.length) {
            await m.react('❌').catch(() => {});
            return m.reply(`❌ No upcoming ${league.name} fixtures found.`);
        }

        const lines = matches.slice(0, 12).map(formatMatch).join('\n');
        await m.reply(`📅 *${league.name} — Fixtures*\n\n${lines}`);
        await m.react('✅').catch(() => {});
    } catch (e) {
        console.error('fixtures error:', e);
        await m.react('❌').catch(() => {});
        await m.reply('❌ Fixtures are unreachable right now. Try again in a bit.');
    }
});
