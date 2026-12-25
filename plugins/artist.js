'use strict';

// Top songs by an artist.   .artist <name>

const { cmd } = require('../arslan');
const yts = require('yt-search');

const SKIP = /interview|reaction|compilation|karaoke|live stream|podcast|full album|playlist|mix\b|mashup|greatest hits|best of|top \d+/i;
const TTL = 10 * 60 * 1000;
const MAX_CACHE = 100;
const cache = new Map();

async function topSongs(artist) {
    const key = artist.toLowerCase();
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < TTL) return hit.list;

    const { videos = [] } = await yts(`${artist} songs`);
    const seen = new Set();
    const list = [];
    for (const v of videos) {
        // single songs only: 1 to 10 minutes
        if (!v.title || SKIP.test(v.title) || v.seconds < 60 || v.seconds > 600) continue;
        // drop re-uploads of the same song (official video, lyrics, audio...)
        const name = v.title.toLowerCase().replace(/\(.*?\)|\[.*?\]|official|video|audio|lyrics?/g, '').replace(/[^\p{L}\p{N}]+/gu, '');
        const id = name || v.videoId;
        if (seen.has(id)) continue;
        seen.add(id);
        list.push(v);
        if (list.length === 10) break;
    }

    if (list.length) {
        cache.set(key, { at: Date.now(), list });
        if (cache.size > MAX_CACHE) cache.delete(cache.keys().next().value);
    }
    return list;
}

cmd({
    pattern: 'artist',
    name: 'artist',
    alias: ['artistsearch', 'songsby'],
    category: 'Download',
    desc: 'Top songs by an artist — artist <name>',
    filename: __filename
}, async (sock, m) => {
    const artist = m.text;
    if (!artist) return m.reply(`🎤 *Usage:* ${m.prefix}artist <name>\n\nExample: ${m.prefix}artist burna boy`);

    await m.react('🔎').catch(() => {});

    try {
        const songs = await topSongs(artist);
        if (!songs.length) {
            await m.react('❌').catch(() => {});
            return m.reply(`❌ No songs found for *${artist}*.`);
        }

        const lines = songs.map((v, i) => `${i + 1}. ${v.title}\n${v.timestamp} • ${(v.author && v.author.name) || 'Unknown'}`);
        await m.reply(`🎤 *Top songs: ${artist}*\n\n${lines.join('\n\n')}\n\nDownload with ${m.prefix}play <song title>`);
        await m.react('✅').catch(() => {});
    } catch (e) {
        await m.react('❌').catch(() => {});
        await m.reply(`❌ Search failed.\n\n_${String(e.message || e).slice(0, 300)}_`);
    }
});
