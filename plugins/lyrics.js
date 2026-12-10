'use strict';

// Get song lyrics (self-contained — no other lib needed except arslan's cmd).
//   .lyrics <artist> - <song>      e.g.  .lyrics Eminem - Lose Yourself

const { cmd } = require('../arslan');

const NYX_BASE = 'https://apis.nyxtechs.net';
const NYX_KEY = process.env.NYX_API_KEY || 'nyxapis';
const MAX_CHARS = 60000;

async function getLyrics(artist, song, timeout = 30000) {
    const qs = new URLSearchParams({ apikey: NYX_KEY, artist, song }).toString();
    const res = await fetch(`${NYX_BASE}/api/search/lyrics?${qs}`, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(timeout)
    });

    const text = await res.text();
    let data;
    try {
        data = JSON.parse(text);
    } catch {
        throw new Error(`Lyrics API invalid JSON (HTTP ${res.status})`);
    }

    if (!res.ok || data?.success === false) {
        throw new Error(data?.error || `Lyrics API HTTP ${res.status}`);
    }

    const lyrics = (data?.lyrics || '').trim();
    if (!lyrics) throw new Error('Lyrics not found');

    return {
        artist: data.artist || artist,
        song: data.song || song,
        lyrics
    };
}

cmd({
    pattern: 'lyrics',
    name: 'lyrics',
    alias: ['lyric', 'lrc'],
    category: 'Search',
    desc: 'Get song lyrics — lyrics <artist> - <song>',
    filename: __filename
}, async (sock, m) => {
    const input = (m.text || (m.quoted && m.quoted.body) || '').trim();
    const parts = input.split(/\s+[-–—|]\s+/);
    const artist = (parts[0] || '').trim();
    const song = parts.slice(1).join(' - ').trim();

    if (!artist || !song) {
        return m.reply(`🎶 *Usage:* ${m.prefix}lyrics <artist> - <song>\n\nExample: ${m.prefix}lyrics Eminem - Lose Yourself`);
    }

    await m.react('🔎').catch(() => {});

    try {
        const res = await getLyrics(artist, song);
        let lyrics = res.lyrics;
        if (lyrics.length > MAX_CHARS) lyrics = lyrics.slice(0, MAX_CHARS) + '…';

        await m.reply(`🎶 *${res.song}*\n👤 ${res.artist}\n\n${lyrics}`);
        await m.react('✅').catch(() => {});
    } catch (e) {
        await m.react('❌').catch(() => {});
        await m.reply(`❌ Could not get lyrics for "${song}" by ${artist}.\n\n_${String(e.message).slice(0, 300)}_`);
    }
});
