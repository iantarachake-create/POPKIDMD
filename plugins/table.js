'use strict';

// League table.   .table epl   |   .table laliga   |   .table kpl

const { cmd } = require('../arslan');
const { resolveLeague, leagueHelp, getTable } = require('../lib/sportsApi');

const num = (v) => (v === null || v === undefined ? '-' : String(v));
const gd = (v) => {
    if (v === null || v === undefined) return '-';
    const n = Number(v);
    return n > 0 ? `+${n}` : String(n);
};

cmd({
    pattern: 'table',
    name: 'table',
    alias: ['standings', 'leaguetable'],
    category: 'Sports',
    desc: 'League table — table <league>',
    filename: __filename
}, async (sock, m) => {
    const league = resolveLeague((m.text || '').trim());
    if (!league || league.sport !== 'soccer') {
        return m.reply(`⚽ Unknown league. Try one of these:\n\n${leagueHelp()}\n\nExample: ${m.prefix}table epl`);
    }

    await m.react('⌛').catch(() => {});

    try {
        const rows = await getTable(league);
        if (!rows.length) {
            await m.react('❌').catch(() => {});
            return m.reply(`❌ No table available for ${league.name} right now.`);
        }

        let body = `${'#'.padEnd(3)}${'Team'.padEnd(15)}${'P'.padStart(3)}${'W'.padStart(3)}${'D'.padStart(3)}${'L'.padStart(3)}${'GD'.padStart(4)}${'Pts'.padStart(4)}\n`;
        rows.slice(0, 20).forEach(r => {
            body += `${num(r.rank).padEnd(3)}${String(r.team).slice(0, 14).padEnd(15)}${num(r.played).padStart(3)}${num(r.wins).padStart(3)}${num(r.draws).padStart(3)}${num(r.losses).padStart(3)}${gd(r.gd).padStart(4)}${num(r.points).padStart(4)}\n`;
        });

        await m.reply(`🏆 *${league.name}*\n\n\`\`\`${body}\`\`\``);
        await m.react('✅').catch(() => {});
    } catch (e) {
        console.error('table error:', e);
        await m.react('❌').catch(() => {});
        await m.reply('❌ The table is unreachable right now. Try again in a bit.');
    }
});
