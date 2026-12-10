'use strict';

// Sports data helper — ESPN first, TheSportsDB as backup. No API keys needed.

const TSDB_KEY = '123';
const TZ = 'Africa/Nairobi';

const LEAGUES = {
    epl: { name: 'English Premier League', sport: 'soccer', espn: 'eng.1', tsdb: '4328' },
    laliga: { name: 'Spanish La Liga', sport: 'soccer', espn: 'esp.1', tsdb: '4335' },
    seriea: { name: 'Italian Serie A', sport: 'soccer', espn: 'ita.1', tsdb: '4332' },
    bundesliga: { name: 'German Bundesliga', sport: 'soccer', espn: 'ger.1', tsdb: '4331' },
    ligue1: { name: 'French Ligue 1', sport: 'soccer', espn: 'fra.1', tsdb: '4334' },
    ucl: { name: 'UEFA Champions League', sport: 'soccer', espn: 'uefa.champions', tsdb: '4480' },
    kpl: { name: 'Kenyan Premier League', sport: 'soccer', espn: null, tsdb: '4745' },
    nba: { name: 'NBA', sport: 'basketball', espn: 'nba', tsdb: null }
};

const LEAGUE_ALIASES = {
    premier: 'epl', pl: 'epl', premierleague: 'epl', england: 'epl',
    la: 'laliga', spain: 'laliga', spanish: 'laliga',
    italy: 'seriea', italian: 'seriea',
    germany: 'bundesliga', german: 'bundesliga',
    france: 'ligue1', french: 'ligue1',
    champions: 'ucl', championsleague: 'ucl', europe: 'ucl',
    kenya: 'kpl', kenyan: 'kpl', fkf: 'kpl',
    basketball: 'nba'
};

/** "epl", "laliga", "premier" ... → league object. Empty input = EPL. Unknown = null. */
function resolveLeague(arg) {
    const key = String(arg || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    if (!key) return { key: 'epl', ...LEAGUES.epl };
    if (LEAGUES[key]) return { key, ...LEAGUES[key] };
    if (LEAGUE_ALIASES[key]) return { key: LEAGUE_ALIASES[key], ...LEAGUES[LEAGUE_ALIASES[key]] };
    return null;
}

function leagueHelp() {
    return Object.entries(LEAGUES).map(([k, v]) => `• ${k} — ${v.name}`).join('\n');
}

async function fetchJson(url) {
    try {
        const res = await fetch(url, {
            headers: { 'User-Agent': 'Mozilla/5.0' },
            signal: AbortSignal.timeout(15000)
        });
        if (!res.ok) return null;
        return await res.json();
    } catch {
        return null;
    }
}

function eatTime(iso) {
    try {
        return new Date(iso).toLocaleTimeString('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit' });
    } catch {
        return '';
    }
}

function eatDate(iso) {
    try {
        return new Date(iso).toLocaleDateString('en-GB', { timeZone: TZ, weekday: 'short', day: '2-digit', month: 'short' });
    } catch {
        return '';
    }
}

/** YYYYMMDD for today ± offsetDays, in Nairobi time. */
function eatDateOffset(offsetDays) {
    const d = new Date(Date.now() + offsetDays * 86400000);
    return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' })
        .format(d).replace(/-/g, '');
}

const isoDay = (yyyymmdd) => `${yyyymmdd.slice(0, 4)}-${yyyymmdd.slice(4, 6)}-${yyyymmdd.slice(6, 8)}`;

function parseEspnEvents(data) {
    return (data?.events || []).map(ev => {
        const comp = ev.competitions?.[0] || {};
        const teams = comp.competitors || [];
        const home = teams.find(c => c.homeAway === 'home') || teams[0] || {};
        const away = teams.find(c => c.homeAway === 'away') || teams[1] || {};
        return {
            home: home.team?.shortDisplayName || home.team?.displayName || 'Home',
            away: away.team?.shortDisplayName || away.team?.displayName || 'Away',
            homeScore: home.score ?? null,
            awayScore: away.score ?? null,
            state: ev.status?.type?.state || 'pre',
            clock: ev.status?.displayClock || '',
            date: ev.date
        };
    });
}

function parseTsdbEvents(data) {
    return (data?.events || []).map(ev => {
        const status = String(ev.strStatus || '').toLowerCase();
        let state = 'pre';
        if (/finish|ft|aet|pen/.test(status)) state = 'post';
        else if (/live|1st|2nd|half|extra/.test(status)) state = 'in';
        return {
            home: ev.strHomeTeam || 'Home',
            away: ev.strAwayTeam || 'Away',
            homeScore: ev.intHomeScore ?? null,
            awayScore: ev.intAwayScore ?? null,
            state,
            clock: ev.strProgress || '',
            date: ev.strTimestamp ? `${ev.strTimestamp}Z` : (ev.dateEvent ? `${ev.dateEvent}T${ev.strTime || '00:00:00'}Z` : null)
        };
    });
}

const espnBoard = (league, day) =>
    fetchJson(`https://site.api.espn.com/apis/site/v2/sports/${league.sport}/${league.espn}/scoreboard?dates=${day}`);
const tsdbDay = (league, day) =>
    fetchJson(`https://www.thesportsdb.com/api/v1/json/${TSDB_KEY}/eventsday.php?d=${isoDay(day)}&l=${league.tsdb}`);

/** Matches of one league across a range of days, filtered by state (pre / in / post). */
async function range(league, from, to, state, source) {
    const seen = new Set();
    const out = [];
    for (let o = from; o <= to; o++) {
        const day = eatDateOffset(o);
        const data = source === 'espn' ? await espnBoard(league, day) : await tsdbDay(league, day);
        const list = source === 'espn' ? parseEspnEvents(data) : parseTsdbEvents(data);
        for (const mt of list) {
            if (mt.state !== state) continue;
            const k = `${mt.home}|${mt.away}|${mt.date}`;
            if (seen.has(k)) continue;
            seen.add(k);
            out.push(mt);
        }
    }
    return out;
}

/** Today's matches (live, upcoming and finished). */
async function getScoreboard(league) {
    const today = eatDateOffset(0);
    if (league.espn) {
        const list = parseEspnEvents(await espnBoard(league, today));
        if (list.length) return list;
    }
    if (league.tsdb) return parseTsdbEvents(await tsdbDay(league, today));
    return [];
}

/** Next matches (next 7 days). */
async function getFixtures(league) {
    if (league.espn) {
        const list = await range(league, 0, 6, 'pre', 'espn');
        if (list.length) return list;
    }
    if (league.tsdb) {
        const list = await range(league, 0, 6, 'pre', 'tsdb');
        if (list.length) return list;
        return parseTsdbEvents(await fetchJson(`https://www.thesportsdb.com/api/v1/json/${TSDB_KEY}/eventsnextleague.php?id=${league.tsdb}`));
    }
    return [];
}

/** Recent results (last 7 days), newest first. */
async function getResults(league) {
    if (league.espn) {
        const list = await range(league, -6, 0, 'post', 'espn');
        if (list.length) return list.reverse();
    }
    if (league.tsdb) {
        const list = await range(league, -6, 0, 'post', 'tsdb');
        if (list.length) return list.reverse();
        return parseTsdbEvents(await fetchJson(`https://www.thesportsdb.com/api/v1/json/${TSDB_KEY}/eventspastleague.php?id=${league.tsdb}`));
    }
    return [];
}

function currentSeason() {
    const now = new Date();
    const y = now.getFullYear();
    return now.getMonth() >= 7 ? `${y}-${y + 1}` : `${y - 1}-${y}`;
}

/** League table (soccer only). */
async function getTable(league) {
    if (league.espn && league.sport === 'soccer') {
        const data = await fetchJson(`https://site.api.espn.com/apis/v2/sports/soccer/${league.espn}/standings`);
        const entries = data?.children?.[0]?.standings?.entries || [];
        if (entries.length) {
            return entries.map(e => {
                const stat = (n) => e.stats?.find(s => s.name === n)?.value ?? null;
                return {
                    rank: stat('rank'),
                    team: e.team?.displayName || e.team?.shortDisplayName || '?',
                    played: stat('gamesPlayed'),
                    wins: stat('wins'),
                    draws: stat('ties'),
                    losses: stat('losses'),
                    gf: stat('pointsFor'),
                    ga: stat('pointsAgainst'),
                    gd: stat('pointDifferential'),
                    points: stat('points')
                };
            }).sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99));
        }
    }
    if (league.tsdb) {
        const data = await fetchJson(`https://www.thesportsdb.com/api/v1/json/${TSDB_KEY}/lookuptable.php?l=${league.tsdb}&s=${currentSeason()}`);
        return (data?.table || []).map(t => ({
            rank: Number(t.intRank) || null,
            team: t.strTeam || '?',
            played: t.intPlayed ?? null,
            wins: t.intWin ?? null,
            draws: t.intDraw ?? null,
            losses: t.intLoss ?? null,
            gf: t.intGoalsFor ?? null,
            ga: t.intGoalsAgainst ?? null,
            gd: t.intGoalDifference ?? null,
            points: t.intPoints ?? null
        })).sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99));
    }
    return [];
}

function formatMatch(mt) {
    if (mt.state === 'post') {
        return `${mt.home} ${mt.homeScore ?? '-'} - ${mt.awayScore ?? '-'} ${mt.away} (FT)`;
    }
    if (mt.state === 'in') {
        const clock = mt.clock ? ` ${mt.clock}` : '';
        return `🔴${clock} ${mt.home} ${mt.homeScore ?? 0} - ${mt.awayScore ?? 0} ${mt.away}`;
    }
    const when = mt.date ? `${eatDate(mt.date)} ${eatTime(mt.date)}` : '';
    return `${mt.home} vs ${mt.away}${when ? ` — ${when}` : ''}`;
}

module.exports = {
    LEAGUES, resolveLeague, leagueHelp,
    getScoreboard, getFixtures, getResults, getTable,
    formatMatch, eatTime, eatDate
};
