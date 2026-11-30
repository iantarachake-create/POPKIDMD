'use strict';
/**
 * POPKID play.js  —  NO third-party download APIs. Everything runs on your own host.
 *
 *   .play <name or YouTube link>    info card, reply 1 = MP3, 2 = MP4
 *   .playmp3 / .song <name|link>    MP3 straight away
 *   .playmp4 / .playvideo <name>    MP4 straight away
 *   .playcheck                      (owner) tests every route on THIS host and says what is broken
 *
 * How it works
 *   search   : yt-search, then yt-dlp "ytsearch1:" as backup
 *   download : yt-dlp, trying several YouTube player clients one after another
 *              (default, tv, ios, mweb, web_embedded, android_vr), self-updating once if YouTube changed.
 *   mp3      : converted with ffmpeg; if ffmpeg is missing the original m4a is sent instead.
 *
 * Optional env vars
 *   YTDLP_COOKIES   path to a cookies.txt (or just put cookies.txt in the bot folder).
 *                   THIS is the fix when your host IP is blocked ("Sign in to confirm you're not a bot").
 *   YTDLP_PATH      path to yt-dlp (otherwise PATH, otherwise auto-downloaded into ./tmp)
 *   FFMPEG_PATH     path to ffmpeg (otherwise @ffmpeg-installer, otherwise PATH)
 *   MAX_DOWNLOAD_MB per-file cap, default 100
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const { promisify } = require('util');
const { cmd } = require('../arslan');

let yts = null;
try { yts = require('yt-search'); } catch { /* yt-dlp search is used instead */ }

const execP = promisify(execFile);

/* ───────────── settings ───────────── */
const MAX_SECONDS = 20 * 60;
const MAX_MB = Number(process.env.MAX_DOWNLOAD_MB) || 100;
const DOC_THRESHOLD = 60 * 1048576;       // bigger than this -> send as a document
const PICK_TTL = 3 * 60 * 1000;           // how long the 1/2 card stays active
const MAX_PARALLEL = 2;
const BIN_DIR = path.join(__dirname, '..', 'tmp');
const CLIENTS = [null, 'tv', 'ios', 'mweb', 'web_embedded', 'android_vr']; // null = yt-dlp default

const FFMPEG = (() => {
    if (process.env.FFMPEG_PATH) return process.env.FFMPEG_PATH;
    try { return require('@ffmpeg-installer/ffmpeg').path; } catch { return 'ffmpeg'; }
})();

/* ───────────── helpers ───────────── */
const TITLE = '┏▣ ◈ *𝗣𝗢𝗣𝗞𝗜𝗗 𝗣𝗟𝗔𝗬* ◈';
const FOOTER = '> © 𝗣𝗢𝗪𝗘𝗥𝗘𝗗 𝗕𝗬 𝗣𝗢𝗣𝗞𝗜𝗗';
const box = (...lines) =>
    `${TITLE}\n┃\n${lines.filter(l => l !== null && l !== undefined).map(l => `┃${l}`).join('\n')}\n┃\n┗▣\n${FOOTER}`;

const clean = (s) => String(s || 'audio').replace(/[<>:"/\\|?*\n\r]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'audio';
const isUrl = (s) => /^https?:\/\//i.test(String(s || '').trim());
const YT_ID = /(?:youtube\.com\/(?:watch\?(?:\S*&)?v=|shorts\/|live\/|embed\/|v\/)|youtu\.be\/|music\.youtube\.com\/watch\?v=)([A-Za-z0-9_-]{11})/i;
const ytId = (u) => YT_ID.exec(String(u || ''))?.[1] || null;
const thumbOf = (id) => `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
const fmtDur = (sec) => { sec = Number(sec); return sec ? `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}` : ''; };
const rm = (...t) => { for (const x of t) { try { fs.rmSync(x, { recursive: true, force: true }); } catch { /* ignore */ } } };
const finalError = (msg) => Object.assign(new Error(msg), { final: true }); // stop trying other clients

// Pull the most useful line out of a yt-dlp error
const shortErr = (e) => {
    const s = String(e?.stderr || e?.message || e || '');
    const lines = s.split('\n').map(l => l.trim()).filter(Boolean);
    const line = lines.reverse().find(l => /ERROR/.test(l)) || lines[0] || s;
    return line.replace(/^ERROR:\s*/, '').replace(/\[youtube\]\s*[\w-]{11}:\s*/i, '').slice(0, 170);
};

const COOKIES = () => {
    const p = process.env.YTDLP_COOKIES || path.join(__dirname, '..', 'cookies.txt');
    return fs.existsSync(p) ? p : null;
};

let running = 0;
const queue = [];
const acquire = () => new Promise((res) => { if (running < MAX_PARALLEL) { running++; return res(); } queue.push(res); });
const release = () => { const n = queue.shift(); if (n) n(); else running--; };
const withSlot = async (fn) => { await acquire(); try { return await fn(); } finally { release(); } };

/* ───────────── yt-dlp ───────────── */
let ytdlpReady = null;
function ensureYtdlp() {
    if (ytdlpReady) return ytdlpReady;
    ytdlpReady = (async () => {
        if (process.env.YTDLP_PATH) return process.env.YTDLP_PATH;
        try { await execP('yt-dlp', ['--version']); return 'yt-dlp'; } catch { /* not on PATH */ }

        const isWin = process.platform === 'win32';
        const local = path.join(BIN_DIR, isWin ? 'yt-dlp.exe' : 'yt-dlp');
        try { await execP(local, ['--version']); return local; } catch { /* not downloaded yet */ }

        const asset = isWin ? 'yt-dlp.exe'
            : process.platform === 'darwin' ? 'yt-dlp_macos'
            : process.arch === 'arm64' ? 'yt-dlp_linux_aarch64' : 'yt-dlp_linux';
        const res = await fetch(`https://github.com/yt-dlp/yt-dlp/releases/latest/download/${asset}`, { redirect: 'follow', signal: AbortSignal.timeout(120000) });
        if (!res.ok) throw new Error(`could not download yt-dlp (HTTP ${res.status})`);
        fs.mkdirSync(BIN_DIR, { recursive: true });
        fs.writeFileSync(local, Buffer.from(await res.arrayBuffer()));
        fs.chmodSync(local, 0o755);
        await execP(local, ['--version']);
        return local;
    })().catch((e) => { ytdlpReady = null; throw e; });
    return ytdlpReady;
}

// Newer yt-dlp needs a JavaScript runtime to solve YouTube's challenges. Node is already here, so hand it over.
// If this yt-dlp is too old to know the option, we remember that and stop passing it.
let jsRuntimeOk = true;

async function ytdlp(args, opts = {}) {
    const bin = await ensureYtdlp();
    const base = ['--no-warnings', '--no-progress', '--socket-timeout', '30', '--retries', '3'];
    if (FFMPEG !== 'ffmpeg') base.push('--ffmpeg-location', FFMPEG);
    const ck = COOKIES();
    if (ck) base.push('--cookies', ck);
    const run = () => execP(bin, [...base, ...(jsRuntimeOk ? ['--js-runtimes', `node:${process.execPath}`] : []), ...args],
        { timeout: opts.timeout || 300000, maxBuffer: 16 * 1024 * 1024 });
    try {
        return await run();
    } catch (e) {
        if (jsRuntimeOk && /no such option|unrecognized arguments|js-runtimes/i.test(String(e?.stderr || e?.message))) {
            jsRuntimeOk = false;
            return run();
        }
        throw e;
    }
}

// One yt-dlp download attempt with one player client. mode: 'mp3' | 'm4a' | 'mp4'
async function attempt(id, mode, client) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'popkid-play-'));
    const args = [
        '--no-playlist',
        '--max-filesize', `${MAX_MB}M`,
        '--match-filter', `duration<=${MAX_SECONDS} & !is_live`,
        '-o', path.join(dir, '%(title).80B.%(ext)s'),
        '--print', 'after_move:filepath', '--no-simulate'
    ];
    if (client) args.push('--extractor-args', `youtube:player_client=${client}`);
    if (mode === 'mp3') args.push('-f', 'ba/b', '-x', '--audio-format', 'mp3', '--audio-quality', '5');
    else if (mode === 'm4a') args.push('-f', 'ba[ext=m4a]/ba/b');
    else args.push('-f', 'b[ext=mp4][height<=720]/bv*[height<=720][ext=mp4]+ba[ext=m4a]/b[height<=720]/b', '--merge-output-format', 'mp4');
    args.push(`https://www.youtube.com/watch?v=${id}`);

    try {
        const { stdout } = await ytdlp(args);
        const printed = stdout.trim().split('\n').filter(Boolean).reverse().find(l => fs.existsSync(l));
        const file = printed || fs.readdirSync(dir).map(f => path.join(dir, f))[0];
        if (!file || !fs.existsSync(file)) throw new Error('no file was produced');
        return { file, dir, ext: path.extname(file).slice(1).toLowerCase(), title: path.basename(file).replace(/\.[^.]+$/, '') };
    } catch (e) {
        rm(dir);
        const msg = String(e?.stderr || e?.message || '');
        if (/File is larger|max-filesize/i.test(msg)) throw finalError(`File is bigger than ${MAX_MB}MB.`);
        if (/does not pass filter/i.test(msg)) throw finalError('Video is longer than 20 minutes (or live).');
        if (/Video unavailable|Private video|has been removed|account.*terminated|not available in your country/i.test(msg)) throw finalError('This video is unavailable.');
        throw Object.assign(new Error(shortErr(msg || e)), { stderr: msg });
    }
}

let updated = false;
async function download(id, kind) {
    const errors = [];
    const pass = async () => {
        for (const client of CLIENTS) {
            const label = client || 'default';
            try {
                if (kind === 'video') return await attempt(id, 'mp4', client);
                try { return await attempt(id, 'mp3', client); }
                catch (e) {
                    if (e.final || !/ffmpeg|ffprobe|postprocess/i.test(String(e.stderr || e.message))) throw e;
                    return await attempt(id, 'm4a', client);      // no ffmpeg on this host: send the original audio
                }
            } catch (e) {
                if (e.final) throw e;
                errors.push(`${label}: ${shortErr(e)}`);
            }
        }
        return null;
    };

    let r = await pass();
    // YouTube changes break old yt-dlp builds: self-update once, then try everything again
    if (!r && !updated) {
        updated = true;
        try { await ytdlp(['-U'], { timeout: 120000 }); errors.push('— yt-dlp updated, retrying —'); r = await pass(); } catch { /* keep going */ }
    }
    if (r) return r;

    const all = errors.join(' | ');
    console.error('[PLAY] all clients failed:', all);
    const blocked = /Sign in|not a bot|confirm you|HTTP Error 403|429|Too Many Requests|blocked/i.test(all);
    throw Object.assign(new Error(blocked
        ? 'YouTube is blocking this server. Add a cookies.txt (see .playcheck).'
        : 'Download failed on every route. Owner: run .playcheck.'), { routes: errors });
}

/* ───────────── search + info ───────────── */
async function searchOne(q) {
    if (yts) {
        try {
            const res = await yts(q);
            const v = (res?.videos || []).find(x => !x.seconds || x.seconds <= MAX_SECONDS) || res?.videos?.[0];
            if (v) return { id: v.videoId, title: v.title, author: v.author?.name || '', seconds: v.seconds, thumb: v.thumbnail || thumbOf(v.videoId) };
        } catch (e) { console.error('[PLAY] yt-search failed:', e.message); }
    }
    try {
        const { stdout } = await ytdlp(['--dump-single-json', '--flat-playlist', '--no-playlist', `ytsearch5:${q}`], { timeout: 60000 });
        const j = JSON.parse(stdout);
        const v = (j.entries || []).find(x => x?.id && (!x.duration || x.duration <= MAX_SECONDS));
        if (v) return { id: v.id, title: v.title, author: v.channel || v.uploader || '', seconds: v.duration || 0, thumb: thumbOf(v.id) };
    } catch (e) { console.error('[PLAY] yt-dlp search failed:', shortErr(e)); }
    return null;
}

async function videoInfo(id) {
    const base = { id, title: 'YouTube video', author: '', seconds: 0, thumb: thumbOf(id) };
    if (yts) {
        try {
            const v = await yts({ videoId: id });
            if (v?.title) return { ...base, title: v.title, author: v.author?.name || '', seconds: v.seconds || 0 };
        } catch { /* fall through */ }
    }
    try {
        const r = await fetch('https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent('https://www.youtube.com/watch?v=' + id), { signal: AbortSignal.timeout(10000) });
        if (r.ok) { const j = await r.json(); return { ...base, title: j.title || base.title, author: j.author_name || '' }; }
    } catch { /* keep defaults */ }
    return base;
}

async function findVideo(query) {
    const q = String(query).trim();
    if (isUrl(q)) {
        const id = ytId(q);
        if (!id) throw finalError('Only YouTube links or song names are supported.');
        return videoInfo(id);
    }
    return searchOne(q);
}

/* ───────────── delivery ───────────── */
async function deliver(m, r, kind, title) {
    const name = clean(title || r.title);
    const size = fs.statSync(r.file).size;
    const big = size > DOC_THRESHOLD;
    if (kind === 'audio') {
        const mime = r.ext === 'mp3' ? 'audio/mpeg' : 'audio/mp4';
        const fileName = `${name}.${r.ext || 'mp3'}`;
        if (big) return m.reply({ document: { url: r.file }, mimetype: mime, fileName, caption: box('🎵 *' + name + '*', '➽ Large file, sent as a document.') });
        return m.reply({ audio: { url: r.file }, mimetype: mime, fileName, ptt: false });
    }
    if (big) return m.reply({ document: { url: r.file }, mimetype: 'video/mp4', fileName: `${name}.mp4`, caption: box('🎬 *' + name + '*', '➽ Large file, sent as a document.') });
    return m.reply({ video: { url: r.file }, mimetype: 'video/mp4', caption: box('🎬 *' + name + '*') });
}

async function fetchAndSend(m, id, title, kind) {
    let r;
    try {
        r = await withSlot(() => download(id, kind));
        await deliver(m, r, kind, title);
        await m.react('✅');
    } finally { if (r?.dir) rm(r.dir); }
}

function fail(m, err) {
    console.error('[PLAY] Error:', err.message);
    const dbg = (m.isOwner || m.isDev) && err.routes?.length ? ['', '*Debug (owner only):*', ...err.routes.map(x => `➽ ${x.slice(0, 200)}`)] : [];
    return m.react('❌').catch(() => {}).then(() => m.reply(box('❌ *𝗣𝗟𝗔𝗬 𝗘𝗥𝗥𝗢𝗥*', `➽ ${err.message}`, ...dbg)));
}

const getQuery = (m, args) => (args?.length ? args.join(' ').trim() : (m.quoted?.body || '').trim());
const usage = (p, name) => box('🎵 *𝗠𝗨𝗦𝗜𝗖 𝗗𝗢𝗪𝗡𝗟𝗢𝗔𝗗𝗘𝗥*', '➽ Enter a song name or YouTube link.', '', `➽ ${p}${name} harlem shake`, `➽ ${p}${name} https://youtu.be/dQw4w9WgXcQ`);

/* ───────────── .play card (reply 1 / 2) ───────────── */
const pending = new Map();   // "chat|sender" -> { id, title, cardId, until }
const handled = new Set();
const busy = new Set();
const pkey = (m) => `${m.from}|${m.sender || ''}`;
const sweep = () => { const n = Date.now(); for (const [k, v] of pending) if (v.until < n) pending.delete(k); if (handled.size > 500) handled.clear(); };
const parsePick = (t) => { t = String(t || '').trim().toLowerCase(); return ['1', 'mp3', 'audio'].includes(t) ? 'audio' : ['2', 'mp4', 'video'].includes(t) ? 'video' : null; };

const registered = cmd({
    pattern: 'play', name: 'play', category: 'Downloaders', aliases: ['ply', 'playy', 'pl'],
    description: 'Search YouTube: info card, then reply 1 = MP3 / 2 = MP4', react: '🎵', filename: __filename
}, async (sock, m, args) => {
    const p = global.BOT_PREFIX || '.';
    const query = getQuery(m, args);
    if (!query) return m.reply(usage(p, 'play'));
    if (query.length > 150) return m.reply(box('❌ *𝗜𝗡𝗩𝗔𝗟𝗜𝗗 𝗤𝗨𝗘𝗥𝗬*', '➽ Keep it under 150 characters.'));
    try {
        await m.react('🔎');
        const v = await findVideo(query);
        if (!v) { await m.react('❌'); return m.reply(box('❌ *𝗡𝗢 𝗥𝗘𝗦𝗨𝗟𝗧𝗦*', `➽ No song found for: ${query}`)); }
        if (v.seconds > MAX_SECONDS) { await m.react('❌'); return m.reply(box('❌ *𝗧𝗢𝗢 𝗟𝗢𝗡𝗚*', `➽ ${v.title} is ${fmtDur(v.seconds)}.`, '➽ Max allowed is 20 minutes.')); }
        const caption = box('🎵 *𝗦𝗢𝗡𝗚*', `➽ ${v.title}`, v.author ? `➽ 👤 ${v.author}` : null, v.seconds ? `➽ ⏱️ ${fmtDur(v.seconds)}` : null,
            `➽ 🔗 https://youtu.be/${v.id}`, '', '*Reply with:*', '1️⃣ = MP3 (audio) 🎧', '2️⃣ = MP4 (video) 🎬');
        let sent;
        try { sent = await m.reply({ image: { url: v.thumb || thumbOf(v.id) }, caption }); }
        catch { sent = await m.reply(caption); }
        sweep();
        pending.set(pkey(m), { id: v.id, title: v.title, cardId: sent?.key?.id, until: Date.now() + PICK_TTL });
        await m.react('✅');
    } catch (err) { await fail(m, err); }
});

registered.onMessage = async (sock, m) => {
    try {
        const kind = parsePick(m.body);
        if (!kind) return false;
        const k = pkey(m);
        const p = pending.get(k);
        if (!p) return false;
        if (p.until < Date.now()) { pending.delete(k); return false; }
        const quotedId = m.quoted?.key?.id;
        if (quotedId && p.cardId && quotedId !== p.cardId) return false;
        if (handled.has(m.id)) return true;
        handled.add(m.id);
        if (busy.has(k)) { await m.reply(box('⏳ *𝗕𝗨𝗦𝗬*', '➽ Your last download is still running.')); return true; }
        busy.add(k);
        pending.delete(k);
        try {
            await m.react('⏳');
            await m.reply(box(`📥 *${kind === 'audio' ? 'MP3' : 'MP4'}*`, `➽ ${p.title}`, '➽ Downloading... please wait.'));
            await fetchAndSend(m, p.id, p.title, kind);
        } catch (err) {
            pending.set(k, { ...p, until: Date.now() + PICK_TTL });   // allow another try
            await fail(m, err);
        } finally { busy.delete(k); }
        return true;
    } catch (err) { console.error('[PLAY] onMessage error:', err.message); return false; }
};

/* ───────────── direct commands ───────────── */
function direct(pattern, aliases, kind, desc) {
    cmd({ pattern, name: pattern, category: 'Downloaders', aliases, description: desc, react: kind === 'audio' ? '🎧' : '🎬', filename: __filename },
        async (sock, m, args) => {
            const p = global.BOT_PREFIX || '.';
            const query = getQuery(m, args);
            if (!query) return m.reply(usage(p, pattern));
            if (query.length > 150) return m.reply(box('❌ *𝗜𝗡𝗩𝗔𝗟𝗜𝗗 𝗤𝗨𝗘𝗥𝗬*', '➽ Keep it under 150 characters.'));
            const k = pkey(m);
            if (busy.has(k)) return m.reply(box('⏳ *𝗕𝗨𝗦𝗬*', '➽ Your last download is still running.'));
            busy.add(k);
            try {
                await m.react('⏳');
                const v = await findVideo(query);
                if (!v) { await m.react('❌'); return m.reply(box('❌ *𝗡𝗢 𝗥𝗘𝗦𝗨𝗟𝗧𝗦*', `➽ No result for: ${query}`)); }
                if (v.seconds > MAX_SECONDS) { await m.react('❌'); return m.reply(box('❌ *𝗧𝗢𝗢 𝗟𝗢𝗡𝗚*', `➽ ${v.title} is ${fmtDur(v.seconds)}.`, '➽ Max allowed is 20 minutes.')); }
                await m.reply(box(`📥 *${kind === 'audio' ? 'MP3' : 'MP4'}*`, `➽ ${v.title}`, '➽ Downloading... please wait.'));
                await fetchAndSend(m, v.id, v.title, kind);
            } catch (err) { await fail(m, err); }
            finally { busy.delete(k); }
        });
}
direct('playmp3', ['song', 'music', 'songmp3', 'ytmp3', 'yta'], 'audio', 'Song straight to MP3 (no card)');
direct('playmp4', ['playvideo', 'songvideo'], 'video', 'Song straight to MP4 (no card)');

/* ───────────── .playcheck (owner): tells you exactly what is wrong on this host ───────────── */
cmd({ pattern: 'playcheck', name: 'playcheck', category: 'Owner', aliases: ['checkplay', 'ytcheck'], description: 'Test the music downloader on this host', filename: __filename },
    async (sock, m) => {
        if (!m.isOwner && !m.isDev) return m.reply(box('❌ *𝗢𝗪𝗡𝗘𝗥 𝗢𝗡𝗟𝗬*'));
        await m.reply(box('🔧 *𝗣𝗟𝗔𝗬 𝗖𝗛𝗘𝗖𝗞*', '➽ Testing... this takes up to a minute.'));
        const out = [];
        try { out.push(`✅ yt-dlp ${(await execP(await ensureYtdlp(), ['--version'])).stdout.trim()}`); }
        catch (e) { out.push(`❌ yt-dlp missing: ${shortErr(e)}`); return m.reply(box('🔧 *𝗣𝗟𝗔𝗬 𝗖𝗛𝗘𝗖𝗞*', ...out)); }
        try { out.push(`✅ ffmpeg ${(await execP(FFMPEG, ['-version'])).stdout.split('\n')[0].slice(0, 40)}`); }
        catch { out.push('⚠️ ffmpeg not found (MP3 will be sent as m4a, MP4 merge may fail)'); }
        out.push(`✅ node ${process.version} (passed to yt-dlp as JS runtime)`);
        out.push(COOKIES() ? '✅ cookies.txt found' : 'ℹ️ no cookies.txt (needed only if YouTube blocks your server)');
        out.push(yts ? '✅ yt-search installed' : 'ℹ️ yt-search missing, using yt-dlp search');

        let anyOk = false;
        for (const client of CLIENTS) {
            const label = client || 'default';
            try {
                const args = ['--no-playlist', '--simulate', '--print', '%(title)s', ...(client ? ['--extractor-args', `youtube:player_client=${client}`] : []), 'https://www.youtube.com/watch?v=dQw4w9WgXcQ'];
                await ytdlp(args, { timeout: 60000 });
                out.push(`✅ client ${label}: works`); anyOk = true;
            } catch (e) { out.push(`❌ client ${label}: ${shortErr(e)}`); }
        }
        out.push('', anyOk ? '➽ At least one route works, so .play should work.'
            : '➽ Every route failed. If it says "Sign in to confirm you\'re not a bot", YouTube blocks this host: add cookies.txt, or run the bot on a VPS/home PC.');
        return m.reply(box('🔧 *𝗣𝗟𝗔𝗬 𝗖𝗛𝗘𝗖𝗞*', ...out));
    });
