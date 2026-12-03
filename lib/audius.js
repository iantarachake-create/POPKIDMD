'use strict';
/**
 * Audius source for .play  (https://docs.audius.org/developers/guides/rest-api)
 * Free, legal, artist-uploaded music. No key needed — only an app_name.
 *
 * Env (all optional):
 *   AUDIUS_API   API host to use first   (default https://api.audius.co)
 *   AUDIUS_APP   app_name sent to Audius  (default POPKIDMD)
 *   PLAY_AUDIUS  "false" = don't use Audius in .play
 */
const APP = process.env.AUDIUS_APP || 'POPKIDMD';
const ENABLED = String(process.env.PLAY_AUDIUS || 'true').toLowerCase() !== 'false';
const HOSTS = [...new Set([
    (process.env.AUDIUS_API || 'https://api.audius.co').replace(/\/+$/, ''),
    'https://api.audius.co',
    'https://discoveryprovider.audius.co'
])];
const UA = 'Mozilla/5.0 (compatible; POPKID-Bot)';

const isAudiusUrl = (s) => /^https?:\/\/(www\.)?audius\.co\/[^\s/]+\/[^\s/]+/i.test(String(s || '').trim());

const norm = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();

// Audius search is fuzzy: only accept a result that really contains what was asked for,
// otherwise .play falls back to YouTube instead of sending a wrong song.
function matches(query, t) {
    const hay = norm(`${t.title} ${t.user?.name || ''} ${t.user?.handle || ''}`);
    const words = norm(query).split(' ').filter(w => w.length >= 2);
    if (!words.length) return false;
    return words.filter(w => hay.includes(w)).length / words.length >= 0.75;
}

async function getJson(path, params, ms = 15000) {
    let lastErr;
    for (const host of HOSTS) {
        try {
            const qs = new URLSearchParams({ ...params, app_name: APP });
            const res = await fetch(`${host}${path}?${qs}`, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(ms) });
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            return { json: await res.json(), host };
        } catch (e) { lastErr = e; }
    }
    throw lastErr || new Error('Audius unreachable');
}

function shape(t, host) {
    const art = t.artwork || {};
    return {
        id: t.id,
        title: t.title || 'Unknown',
        artist: t.user?.name || t.user?.handle || 'Unknown',
        seconds: Number(t.duration) || 0,
        plays: Number(t.play_count) || 0,
        genre: t.genre || '',
        thumbnail: art['480x480'] || art['1000x1000'] || art['150x150'] || null,
        url: t.permalink ? `https://audius.co${t.permalink}` : 'https://audius.co',
        host
    };
}

// query = song name OR an audius.co track link. Returns a track object or null.
async function findTrack(query) {
    if (!ENABLED) return null;
    const q = String(query || '').trim();
    if (isAudiusUrl(q)) {
        const { json, host } = await getJson('/v1/resolve', { url: q });
        const t = json?.data;
        return t && t.id && t.is_streamable !== false ? shape(t, host) : null;
    }
    const { json, host } = await getJson('/v1/tracks/search', { query: q, limit: '10' });
    const hit = (json?.data || []).find(t => t && t.id && t.is_streamable !== false && !t.is_delete && matches(q, t));
    return hit ? shape(hit, host) : null;
}

// Downloads the MP3 (the /stream endpoint redirects to the storage node).
async function downloadTrack(track, maxBytes) {
    let lastErr;
    for (const host of [...new Set([track.host, ...HOSTS])]) {
        try {
            const res = await fetch(`${host}/v1/tracks/${encodeURIComponent(track.id)}/stream?app_name=${encodeURIComponent(APP)}`,
                { headers: { 'User-Agent': UA }, redirect: 'follow', signal: AbortSignal.timeout(180000) });
            if (!res.ok) throw new Error(`stream HTTP ${res.status}`);
            const len = Number(res.headers.get('content-length')) || 0;
            if (len && len > maxBytes) { const e = new Error(`file bigger than ${Math.round(maxBytes / 1048576)}MB`); e.final = true; throw e; }
            const buffer = Buffer.from(await res.arrayBuffer());
            if (!buffer.length) throw new Error('empty audio');
            if (buffer.length > maxBytes) { const e = new Error(`file bigger than ${Math.round(maxBytes / 1048576)}MB`); e.final = true; throw e; }
            return { buffer, mimeType: 'audio/mpeg', ext: 'mp3' };
        } catch (e) { if (e.final) throw e; lastErr = e; }
    }
    throw lastErr || new Error('Audius stream failed');
}

async function ping() {
    const { json } = await getJson('/v1/tracks/trending', { limit: '1' }, 10000);
    return Array.isArray(json?.data) && json.data.length > 0;
}

module.exports = { findTrack, downloadTrack, ping, isAudiusUrl, matches, ENABLED };
