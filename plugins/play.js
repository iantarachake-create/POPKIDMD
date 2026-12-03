'use strict';
/**
 * POPKID play.js — one self-contained file (nothing imported from src/libraries).
 * Same pipeline as the other bot's ytmusic.js, rewritten for this bot.
 *
 *   .play  <name | YouTube link>   info card + audio
 *   .play2 <name | YouTube link>   info card + video
 *   .playcheck (owner)             shows which download routes work on THIS host
 *
 * SEARCH   1) yt-search   2) yt-dlp "ytsearch"
 * DOWNLOAD 1) ab-downloader   (optional npm package: its MP3/MP4 links come from their own CDN)
 *          2) yt-dlp          (binary is auto-downloaded to ./tmp, tries several player clients)
 *          3) @distube/ytdl-core (optional npm package, direct from YouTube; video+audio joined by ffmpeg)
 * Routes 1 and 3 are used only if the package is installed; the plugin works with just route 2.
 * MP3 files get ID3 tags (title/artist/cover) when the optional "node-id3" package is installed.
 *
 * Optional env: YTDLP_COOKIES (path to cookies.txt, or put cookies.txt / ytmusic.txt in the bot folder),
 *               YTDLP_PATH, FFMPEG_PATH, MAX_DOWNLOAD_MB (default 100)
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile, spawn } = require('child_process');
const { promisify } = require('util');
const { cmd } = require('../arslan');
const audius = require('../lib/audius');

const execP = promisify(execFile);
const opt = (name) => { try { return require(name); } catch { return null; } };
const yts = opt('yt-search');
const NodeID3 = opt('node-id3');

/* ───────────── settings ───────────── */
const MAX_SECONDS = 30 * 60;
const MAX_AUDIO_BYTES = (Number(process.env.MAX_DOWNLOAD_MB) || 100) * 1048576;
const MAX_VIDEO_BYTES = Math.max(MAX_AUDIO_BYTES, 150 * 1048576);
const DOC_THRESHOLD = 60 * 1048576;                    // bigger videos are sent as a document
const BIN_DIR = path.join(__dirname, '..', 'tmp');
const ROOT = path.join(__dirname, '..');
const CLIENTS = [null, 'tv', 'ios', 'mweb', 'web_embedded', 'android_vr'];   // null = yt-dlp default
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

const FFMPEG = (() => {
    if (process.env.FFMPEG_PATH) return process.env.FFMPEG_PATH;
    try { return require('@ffmpeg-installer/ffmpeg').path; } catch { return 'ffmpeg'; }
})();

/* ───────────── helpers ───────────── */
const box = (title, ...lines) => `┏▣ ◈ *${title}* ◈\n┃\n${lines.filter(l => l != null).map(l => `┃${l}`).join('\n')}\n┃\n┗▣\n> © 𝗣𝗢𝗪𝗘𝗥𝗘𝗗 𝗕𝗬 𝗣𝗢𝗣𝗞𝗜𝗗`;
const rm = (...t) => { for (const x of t) { try { fs.rmSync(x, { recursive: true, force: true }); } catch { /* ignore */ } } };
const clean = (s) => String(s || 'file').replace(/[<>:"/\\|?*\n\r]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'file';
const YT_ID = /(?:youtube\.com\/(?:watch\?(?:\S*&)?v=|shorts\/|live\/|embed\/|v\/)|youtu\.be\/|music\.youtube\.com\/watch\?v=)([A-Za-z0-9_-]{11})/i;
const ytId = (u) => YT_ID.exec(String(u || ''))?.[1] || null;
const thumbOf = (id) => `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
const fmtDur = (sec) => {
    const s = Math.max(0, Math.floor(Number(sec) || 0));
    const h = Math.floor(s / 3600), mi = Math.floor((s % 3600) / 60), r = s % 60;
    return h ? `${h}:${String(mi).padStart(2, '0')}:${String(r).padStart(2, '0')}` : `${mi}:${String(r).padStart(2, '0')}`;
};
const fmtNum = (n) => Number(n || 0).toLocaleString();
const finalError = (msg) => Object.assign(new Error(msg), { final: true });
const shortErr = (e) => {
    const s = String(e?.stderr || e?.message || e || '');
    const lines = s.split('\n').map(l => l.trim()).filter(Boolean);
    const line = lines.reverse().find(l => /ERROR/.test(l)) || lines[0] || s;
    return line.replace(/^ERROR:\s*/, '').replace(/\[youtube\]\s*[\w-]{11}:\s*/i, '').slice(0, 170);
};

// cookies: YTDLP_COOKIES, or cookies.txt / ytmusic.txt / ytcook.txt in the bot folder (read on every use)
function cookieFile() {
    const list = [process.env.YTDLP_COOKIES, path.join(ROOT, 'cookies.txt'), path.join(ROOT, 'ytmusic.txt'), path.join(ROOT, 'ytcook.txt')];
    return list.find(p => p && fs.existsSync(p)) || null;
}
function cookieHeader() {
    const f = cookieFile();
    if (!f) return '';
    try {
        return fs.readFileSync(f, 'utf8').split('\n').map(l => l.trim())
            .filter(l => l && (!l.startsWith('#') || l.startsWith('#HttpOnly_')))
            .map(l => { const p = l.replace(/^#HttpOnly_/, '').split('\t'); return p.length >= 7 ? `${p[5]}=${p[6]}` : l; }).join('; ');
    } catch { return ''; }
}

let running = 0;
const waiting = [];
const withSlot = async (fn) => {
    if (running >= 2) await new Promise(res => waiting.push(res)); else running++;
    try { return await fn(); } finally { const n = waiting.shift(); if (n) n(); else running--; }
};

/* ───────────── yt-dlp binary ───────────── */
let ytdlpReady = null;
function ensureYtdlp() {
    if (ytdlpReady) return ytdlpReady;
    ytdlpReady = (async () => {
        if (process.env.YTDLP_PATH) return process.env.YTDLP_PATH;
        try { await execP('yt-dlp', ['--version']); return 'yt-dlp'; } catch { /* not on PATH */ }
        const isWin = process.platform === 'win32';
        const local = path.join(BIN_DIR, isWin ? 'yt-dlp.exe' : 'yt-dlp');
        try { await execP(local, ['--version']); return local; } catch { /* not downloaded yet */ }
        const asset = isWin ? 'yt-dlp.exe' : process.platform === 'darwin' ? 'yt-dlp_macos'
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

let jsRuntimeOk = true;     // newer yt-dlp wants a JS runtime; Node is already here
async function ytdlp(args, timeout = 300000) {
    const bin = await ensureYtdlp();
    const base = ['--no-warnings', '--no-progress', '--socket-timeout', '30', '--retries', '3'];
    if (FFMPEG !== 'ffmpeg') base.push('--ffmpeg-location', FFMPEG);
    const ck = cookieFile();
    if (ck) base.push('--cookies', ck);
    const run = () => execP(bin, [...base, ...(jsRuntimeOk ? ['--js-runtimes', `node:${process.execPath}`] : []), ...args],
        { timeout, maxBuffer: 16 * 1024 * 1024, killSignal: 'SIGKILL' });
    try { return await run(); } catch (e) {
        if (jsRuntimeOk && /no such option|unrecognized arguments|js-runtimes/i.test(String(e?.stderr || e?.message))) { jsRuntimeOk = false; return run(); }
        throw e;
    }
}

/* ───────────── search + info ───────────── */
function fromYts(v) {
    return {
        videoId: v.videoId, url: v.url || `https://www.youtube.com/watch?v=${v.videoId}`, title: v.title || '', type: 'video',
        author: { name: v.author?.name || 'YouTube', url: v.author?.url || '' },
        seconds: v.seconds || 0, timestamp: v.timestamp || fmtDur(v.seconds), views: v.views || 0, ago: v.ago || '',
        thumbnail: v.thumbnail || v.image || thumbOf(v.videoId)
    };
}
function fromDlp(e) {
    const id = e.id, th = (e.thumbnails || []).filter(t => t?.url);
    return {
        videoId: id, url: `https://www.youtube.com/watch?v=${id}`, title: e.title || '', type: 'video',
        author: { name: e.uploader || e.channel || 'YouTube', url: e.uploader_url || e.channel_url || '' },
        seconds: e.duration || 0, timestamp: fmtDur(e.duration), views: e.view_count || 0, ago: '',
        thumbnail: th[th.length - 1]?.url || thumbOf(id)
    };
}
async function ytsRetry(arg, tries = 3) {
    let last;
    for (let i = 0; i < tries; i++) {
        try { return await yts(arg); } catch (e) { last = e; if (i < tries - 1) await new Promise(r => setTimeout(r, 1500)); }
    }
    throw last;
}

async function searchVideo(query) {
    if (yts) {
        try {
            const res = await ytsRetry(query);
            const pick = (res?.videos || []).find(v => v?.videoId);
            if (pick) return fromYts(pick);
        } catch (e) { console.log('[PLAY] yt-search failed:', e.message); }
    }
    try {
        const { stdout } = await ytdlp(['--dump-single-json', '--flat-playlist', '--no-playlist', `ytsearch1:${query}`], 60000);
        const e = (JSON.parse(stdout).entries || []).find(x => x?.id);
        if (e) return fromDlp(e);
    } catch (e) { console.log('[PLAY] yt-dlp search failed:', shortErr(e)); }
    return null;
}

async function videoById(id) {
    if (yts) {
        try { const v = await ytsRetry({ videoId: id }); if (v?.title) return fromYts({ ...v, videoId: id }); } catch { /* fall through */ }
    }
    try {
        const { stdout } = await ytdlp(['--dump-single-json', '--no-playlist', `https://www.youtube.com/watch?v=${id}`], 60000);
        const j = JSON.parse(stdout);
        if (j?.title) return fromDlp({ ...j, id });
    } catch { /* fall through */ }
    try {
        const r = await fetch('https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent('https://www.youtube.com/watch?v=' + id), { signal: AbortSignal.timeout(10000) });
        if (r.ok) { const j = await r.json(); return fromYts({ videoId: id, title: j.title, author: { name: j.author_name } }); }
    } catch { /* fall through */ }
    return fromYts({ videoId: id, title: 'YouTube video' });
}

async function findVideo(query) {
    const q = String(query).trim();
    if (/^https?:\/\//i.test(q)) {
        const id = ytId(q);
        if (!id) throw finalError('Only YouTube links or song names are supported.');
        return videoById(id);
    }
    return searchVideo(q);
}

/* ───────────── download route 1: ab-downloader (optional package) ───────────── */
async function loadAb() {
    let mod = opt('ab-downloader');
    if (!mod) { try { mod = await import('ab-downloader'); } catch { return null; } }
    return mod?.youtube || mod?.default?.youtube || null;
}

async function directGet(url, maxBytes) {
    const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(600000) });
    if (!res.ok) throw new Error(`direct download failed (HTTP ${res.status})`);
    const buffer = Buffer.from(await res.arrayBuffer());
    if (!buffer.length) throw new Error('direct download was empty');
    if (buffer.length > maxBytes) throw new Error(`file bigger than ${Math.round(maxBytes / 1048576)}MB`);
    return buffer;
}

// ab-downloader's MP4 is fragmented: repack it (no re-encode) so WhatsApp can seek and show the duration
function ffmpegRun(args) {
    return new Promise((resolve, reject) => {
        const ff = spawn(FFMPEG, args, { stdio: 'ignore', timeout: 120000 });
        ff.on('error', reject);
        ff.on('close', (c) => (c === 0 ? resolve() : reject(new Error('ffmpeg ' + c))));
    });
}
async function remuxMp4(buffer) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'popkid-remux-'));
    try {
        fs.writeFileSync(path.join(dir, 'in.mp4'), buffer);
        await ffmpegRun(['-y', '-i', path.join(dir, 'in.mp4'), '-c', 'copy', '-movflags', '+faststart', path.join(dir, 'out.mp4')]);
        return fs.readFileSync(path.join(dir, 'out.mp4'));
    } catch { return buffer; }
    finally { rm(dir); }
}

async function viaAb(id, want) {
    const abYoutube = await loadAb();
    if (!abYoutube) throw new Error('ab-downloader not installed');
    const data = await abYoutube(`https://www.youtube.com/watch?v=${id}`);
    if (!data || data.status === false) throw new Error(data?.message || 'ab-downloader returned nothing');
    if (want === 'audio') {
        if (!data.mp3) throw new Error('ab-downloader gave no audio link');
        return { buffer: await directGet(data.mp3, MAX_AUDIO_BYTES), mimeType: 'audio/mpeg', ext: 'mp3' };
    }
    if (!data.mp4) throw new Error('ab-downloader gave no video link');
    return { buffer: await remuxMp4(await directGet(data.mp4, MAX_VIDEO_BYTES)), mimeType: 'video/mp4', ext: 'mp4' };
}

/* ───────────── download route 2: yt-dlp binary ───────────── */
async function dlpAttempt(id, want, client) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'popkid-ytdlp-'));
    const args = ['--no-playlist', '--max-filesize', `${Math.round((want === 'audio' ? MAX_AUDIO_BYTES : MAX_VIDEO_BYTES) / 1048576)}M`,
        '--match-filter', `duration<=${MAX_SECONDS} & !is_live`, '-o', path.join(dir, `${want}.%(ext)s`)];
    if (client) args.push('--extractor-args', `youtube:player_client=${client}`);
    if (want === 'audio') args.push('-f', 'ba[ext=m4a]/ba/b');
    else args.push('-f', 'b[ext=mp4][height<=720]/bv*[height<=720][ext=mp4]+ba[ext=m4a]/b[height<=720]/b', '--merge-output-format', 'mp4');
    args.push(`https://www.youtube.com/watch?v=${id}`);
    try {
        await ytdlp(args);
        const file = fs.readdirSync(dir).map(f => path.join(dir, f)).find(f => fs.statSync(f).isFile());
        if (!file) throw new Error('yt-dlp produced no file');
        const ext = path.extname(file).slice(1).toLowerCase();
        const buffer = fs.readFileSync(file);
        if (!buffer.length) throw new Error('yt-dlp file was empty');
        if (want === 'audio') {
            const mimeType = ext === 'mp3' ? 'audio/mpeg' : ext === 'webm' ? 'audio/webm' : 'audio/mp4';
            return { buffer, mimeType, ext };
        }
        return { buffer: ext === 'mp4' ? await remuxMp4(buffer) : buffer, mimeType: 'video/mp4', ext: 'mp4' };
    } catch (e) {
        const msg = String(e?.stderr || e?.message || '');
        if (/File is larger|max-filesize/i.test(msg)) throw finalError('File is too big for WhatsApp.');
        if (/does not pass filter/i.test(msg)) throw finalError('Video is too long (or live).');
        if (/Video unavailable|Private video|has been removed|account.*terminated|not available in your country/i.test(msg)) throw finalError('This video is unavailable.');
        throw Object.assign(new Error(shortErr(msg || e)), { stderr: msg });
    } finally { rm(dir); }
}

let updated = false;
async function viaYtDlp(id, want, errors) {
    const pass = async () => {
        for (const client of CLIENTS) {
            try { return await dlpAttempt(id, want, client); }
            catch (e) { if (e.final) throw e; errors.push(`yt-dlp ${client || 'default'}: ${shortErr(e)}`); }
        }
        return null;
    };
    let r = await pass();
    if (!r && !updated) {                       // YouTube changed: self-update yt-dlp once and retry
        updated = true;
        try { await ytdlp(['-U'], 120000); r = await pass(); } catch { /* keep going */ }
    }
    if (!r) throw new Error('yt-dlp failed on every player client');
    return r;
}

/* ───────────── download route 3: @distube/ytdl-core (optional package) ───────────── */
async function streamToBuffer(stream, maxBytes) {
    const chunks = []; let total = 0;
    const timer = setTimeout(() => stream.destroy(new Error('ytdl-core timed out')), 180000);
    try {
        for await (const c of stream) {
            total += c.length;
            if (total > maxBytes) throw new Error(`file bigger than ${Math.round(maxBytes / 1048576)}MB`);
            chunks.push(c);
        }
    } finally { clearTimeout(timer); }
    const b = Buffer.concat(chunks);
    if (!b.length) throw new Error('ytdl-core download was empty');
    return b;
}

async function viaYtdlCore(id, want) {
    let lib = opt('@distube/ytdl-core');
    if (!lib) { try { lib = await import('@distube/ytdl-core'); } catch { throw new Error('@distube/ytdl-core not installed'); } }
    const { Ytdl, Quality, chooseFormat } = lib.Ytdl ? lib : (lib.default || {});
    if (!Ytdl) throw new Error('@distube/ytdl-core has no Ytdl class (different version)');
    const cookie = cookieHeader();
    let yt;
    try { yt = new Ytdl(cookie ? { cookie } : {}); } catch { yt = new Ytdl({}); }
    const url = `https://www.youtube.com/watch?v=${id}`;
    const info = await yt.getInfo(url);
    if (want === 'audio') {
        const format = chooseFormat(info.formats, { quality: Quality.HighestAudio, filter: { hasAudio: true, hasVideo: false } });
        const buffer = await streamToBuffer(yt.download(info, { format }), MAX_AUDIO_BYTES);
        return { buffer, mimeType: (format.mimeType || '').split(';')[0].trim() || 'audio/mp4', ext: format.container === 'webm' ? 'webm' : 'm4a' };
    }
    const vf = (extra) => ({ quality: Quality.HighestVideo, filter: (f) => f.hasVideo && !f.hasAudio && (f.height || 0) <= 720 && extra(f) });
    let videoFormat;
    try { videoFormat = chooseFormat(info.formats, vf(f => f.container === 'mp4' && ((f.videoCodec || '') + (f.mimeType || '')).includes('avc1'))); }
    catch { try { videoFormat = chooseFormat(info.formats, vf(f => f.container === 'mp4')); } catch { videoFormat = chooseFormat(info.formats, vf(() => true)); } }
    let audioFormat;
    try { audioFormat = chooseFormat(info.formats, { quality: Quality.HighestAudio, filter: { hasAudio: true, hasVideo: false, container: 'mp4' } }); }
    catch { audioFormat = chooseFormat(info.formats, { quality: Quality.HighestAudio, filter: { hasAudio: true, hasVideo: false } }); }
    const v = await streamToBuffer(yt.download(info, { format: videoFormat }), MAX_VIDEO_BYTES);
    const a = await streamToBuffer(yt.download(info, { format: audioFormat }), MAX_AUDIO_BYTES);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'popkid-mux-'));
    try {
        const aext = audioFormat.container === 'webm' ? 'webm' : 'm4a';
        fs.writeFileSync(path.join(dir, 'v.mp4'), v);
        fs.writeFileSync(path.join(dir, 'a.' + aext), a);
        await ffmpegRun(['-y', '-i', path.join(dir, 'v.mp4'), '-i', path.join(dir, 'a.' + aext), '-c', 'copy', '-movflags', '+faststart', path.join(dir, 'out.mp4')]);
        return { buffer: fs.readFileSync(path.join(dir, 'out.mp4')), mimeType: 'video/mp4', ext: 'mp4' };
    } finally { rm(dir); }
}

/* ───────────── the chain ───────────── */
async function getMedia(id, want) {
    const errors = [];
    const routes = [
        ['ab-downloader', () => viaAb(id, want)],
        ['yt-dlp', () => viaYtDlp(id, want, errors)],
        ['ytdl-core', () => viaYtdlCore(id, want)]
    ];
    for (const [name, run] of routes) {
        try { return await run(); }
        catch (e) {
            if (e.final) throw e;
            errors.push(`${name}: ${shortErr(e)}`);
            if (!/not installed|different version/.test(e.message)) console.log(`[PLAY] ${name} (${want}) failed:`, e.message);
        }
    }
    const all = errors.join(' | ');
    const blocked = /Sign in|not a bot|confirm you|HTTP Error 403|429|Too Many Requests|blocked/i.test(all);
    throw Object.assign(new Error(blocked
        ? 'YouTube is blocking this server. Add a cookies.txt file (see .playcheck).'
        : 'Download failed on every route. Owner: run .playcheck.'), { routes: errors });
}

// ID3 tags for MP3 (needs optional "node-id3"); never breaks the download
async function tagMp3(buffer, mimeType, meta) {
    try {
        if (!NodeID3 || !Buffer.isBuffer(buffer) || !/mpeg/.test(mimeType || '') || !meta.title) return buffer;
        let cover = null;
        if (meta.thumbnail) {
            try { const r = await fetch(meta.thumbnail, { headers: { 'user-agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(10000) }); if (r.ok) cover = Buffer.from(await r.arrayBuffer()); } catch { /* no cover */ }
        }
        const tags = { title: meta.title, artist: meta.artist || undefined, album: meta.album || 'YouTube Audio', year: String(new Date().getFullYear()), comment: { language: 'eng', text: `Downloaded from ${meta.source || 'YouTube'}${meta.url ? ': ' + meta.url : ''}` } };
        if (cover) tags.APIC = cover;
        return NodeID3.write(tags, buffer) || buffer;
    } catch { return buffer; }
}

/* ───────────── commands ───────────── */
const busy = new Set();
const getQuery = (m, args) => (args?.length ? args.join(' ').trim() : (m.quoted?.body || '').trim());
const usage = (p, name) => box('𝗣𝗢𝗣𝗞𝗜𝗗 𝗣𝗟𝗔𝗬', '➽ Enter a song name or YouTube link.', '', `➽ ${p}${name} harlem shake`, `➽ ${p}${name} https://youtu.be/dQw4w9WgXcQ`);

function play(pattern, aliases, want, desc) {
    cmd({ pattern, name: pattern, category: 'Downloaders', aliases, description: desc, react: want === 'audio' ? '🎧' : '🎬', filename: __filename },
        async (sock, m, args) => {
            const p = global.BOT_PREFIX || '.';
            const query = getQuery(m, args);
            if (!query) return m.reply(usage(p, pattern));
            if (query.length > 200) return m.reply(box('❌ 𝗜𝗡𝗩𝗔𝗟𝗜𝗗', '➽ Keep the search under 200 characters.'));
            const key = `${m.from}|${m.sender || ''}`;
            if (busy.has(key)) return m.reply(box('⏳ 𝗕𝗨𝗦𝗬', '➽ Your last download is still running.'));
            busy.add(key);
            try {
                await m.react('🔎');

                // 1) Audius first (free, legal music API) — falls back to the YouTube routes below
                if (want === 'audio' && audius.ENABLED && (!/^https?:\/\//i.test(query) || audius.isAudiusUrl(query))) {
                    let track = null;
                    try { track = await audius.findTrack(query); } catch (e) { console.log('[PLAY] Audius failed:', e.message); }
                    if (track && track.seconds <= MAX_SECONDS) {
                        try {
                            const card = box('𝗣𝗢𝗣𝗞𝗜𝗗 𝗣𝗟𝗔𝗬',
                                `➽ 🎵 Title: ${track.title}`, `➽ 👤 Artist: ${track.artist}`,
                                `➽ ⏱️ Duration: ${fmtDur(track.seconds)}`, `➽ ▶️ Plays: ${fmtNum(track.plays)}`,
                                track.genre ? `➽ 🎼 Genre: ${track.genre}` : null, `➽ 🔗 ${track.url}`, '',
                                '➽ 🟣 Source: Audius', '➽ ⏳ Sending audio, please wait...');
                            if (track.thumbnail) { try { await m.reply({ image: { url: track.thumbnail }, caption: card }); } catch { await m.reply(card); } }
                            else await m.reply(card);
                            const media = await withSlot(() => audius.downloadTrack(track, MAX_AUDIO_BYTES));
                            const tagged = await tagMp3(media.buffer, media.mimeType, { title: track.title, artist: track.artist, thumbnail: track.thumbnail, url: track.url, album: 'Audius', source: 'Audius' });
                            const fname = `${clean(track.artist + ' - ' + track.title)}.mp3`;
                            if (tagged.length > DOC_THRESHOLD) await m.reply({ document: tagged, mimetype: 'audio/mpeg', fileName: fname });
                            else await m.reply({ audio: tagged, mimetype: 'audio/mpeg', fileName: fname, ptt: false });
                            await m.react('✅');
                            return;
                        } catch (e) { console.log('[PLAY] Audius download failed, falling back:', e.message); }
                    }
                    if (audius.isAudiusUrl(query)) { await m.react('❌'); return m.reply(box('❌ 𝗡𝗢 𝗥𝗘𝗦𝗨𝗟𝗧𝗦', '➽ Could not get that Audius track.')); }
                }

                const v = await findVideo(query);
                if (!v) { await m.react('❌'); return m.reply(box('❌ 𝗡𝗢 𝗥𝗘𝗦𝗨𝗟𝗧𝗦', `➽ Nothing found for: ${query}`)); }
                if (v.seconds > MAX_SECONDS) { await m.react('❌'); return m.reply(box('❌ 𝗧𝗢𝗢 𝗟𝗢𝗡𝗚', `➽ ${v.title} is ${fmtDur(v.seconds)} (max ${MAX_SECONDS / 60} min).`)); }

                const card = box('𝗣𝗢𝗣𝗞𝗜𝗗 𝗣𝗟𝗔𝗬',
                    `➽ 🎵 Title: ${v.title}`, `➽ 👤 Channel: ${v.author.name}`,
                    `➽ ⏱️ Duration: ${v.timestamp || '?'}`, `➽ 👁️ Views: ${fmtNum(v.views)}`,
                    v.ago ? `➽ 📅 Uploaded: ${v.ago}` : null, `➽ 🔗 ${v.url}`, '',
                    `➽ ⏳ Sending ${want === 'audio' ? 'audio' : 'video'}, please wait...`);
                try { await m.reply({ image: { url: v.thumbnail }, caption: card }); } catch { await m.reply(card); }

                const name = clean(v.title);
                const media = await withSlot(() => getMedia(v.videoId, want));
                if (want === 'audio') {
                    const tagged = await tagMp3(media.buffer, media.mimeType, { title: v.title, artist: v.author.name, thumbnail: v.thumbnail, url: v.url });
                    if (tagged.length > DOC_THRESHOLD) await m.reply({ document: tagged, mimetype: media.mimeType, fileName: `${name}.${media.ext || 'mp3'}` });
                    else await m.reply({ audio: tagged, mimetype: media.mimeType, fileName: `${name}.${media.ext || 'mp3'}`, ptt: false });
                } else if (media.buffer.length > DOC_THRESHOLD) {
                    await m.reply({ document: media.buffer, mimetype: 'video/mp4', fileName: `${name}.mp4` });
                } else {
                    await m.reply({ video: media.buffer, mimetype: 'video/mp4', fileName: `${name}.mp4`, caption: `🎬 ${v.title}` });
                }
                await m.react('✅');
            } catch (err) {
                console.error('[PLAY] Error:', err.message);
                const dbg = (m.isOwner || m.isDev) && err.routes?.length ? ['', '*Debug (owner only):*', ...[...new Set(err.routes.map(x => x.replace(/Use --cookies.*$/i, '').replace(/\s+/g, ' ').trim().slice(0, 110)))].map(x => `➽ ${x}`)] : [];
                await m.react('❌').catch(() => {});
                await m.reply(box('❌ 𝗣𝗟𝗔𝗬 𝗘𝗥𝗥𝗢𝗥', `➽ ${err.message}`, ...dbg));
            } finally { busy.delete(key); }
        });
}
play('play', ['song', 'music', 'playmp3', 'ytmp3', 'yta'], 'audio', 'Search YouTube and send the audio');
play('play2', ['playvideo', 'playmp4', 'songvideo'], 'video', 'Search YouTube and send the video');

/* ───────────── .playcheck (owner) ───────────── */
cmd({ pattern: 'playcheck', name: 'playcheck', category: 'Owner', aliases: ['checkplay', 'ytcheck'], description: 'Test the play downloader on this host', filename: __filename },
    async (sock, m) => {
        if (!m.isOwner && !m.isDev) return m.reply(box('❌ 𝗢𝗪𝗡𝗘𝗥 𝗢𝗡𝗟𝗬'));
        await m.reply(box('🔧 𝗣𝗟𝗔𝗬 𝗖𝗛𝗘𝗖𝗞', '➽ Testing... this takes up to a minute.'));
        const out = [];
        out.push((await loadAb()) ? '✅ route 1: ab-downloader installed' : 'ℹ️ route 1: ab-downloader not installed (optional)');
        try { out.push(`✅ route 2: yt-dlp ${(await execP(await ensureYtdlp(), ['--version'])).stdout.trim()}`); }
        catch (e) { out.push(`❌ route 2: yt-dlp missing: ${shortErr(e)}`); }
        let ytdlOk = false; try { ytdlOk = !!(opt('@distube/ytdl-core') || await import('@distube/ytdl-core')); } catch { /* no */ }
        out.push(ytdlOk ? '✅ route 3: @distube/ytdl-core installed' : 'ℹ️ route 3: @distube/ytdl-core not installed (optional)');
        try { out.push((await audius.ping()) ? '✅ Audius API reachable' : '⚠️ Audius API returned no tracks'); } catch (e) { out.push(`❌ Audius API: ${shortErr(e)}`); }
        try { out.push(`✅ ffmpeg ${(await execP(FFMPEG, ['-version'])).stdout.split('\n')[0].slice(0, 40)}`); } catch { out.push('⚠️ ffmpeg not found (video joining/repacking may fail)'); }
        out.push(cookieFile() ? '✅ cookies file found' : 'ℹ️ no cookies file (needed only if YouTube blocks your server)');
        out.push(yts ? '✅ yt-search installed' : 'ℹ️ yt-search missing, using yt-dlp search');
        out.push(NodeID3 ? '✅ node-id3 installed (MP3 tags on)' : 'ℹ️ node-id3 not installed (MP3 tags off)');
        let anyOk = false;
        for (const client of CLIENTS) {
            try {
                await ytdlp(['--no-playlist', '--simulate', '--print', '%(title)s', ...(client ? ['--extractor-args', `youtube:player_client=${client}`] : []), 'https://www.youtube.com/watch?v=dQw4w9WgXcQ'], 60000);
                out.push(`✅ yt-dlp client ${client || 'default'}: works`); anyOk = true;
            } catch (e) { out.push(`❌ yt-dlp client ${client || 'default'}: ${shortErr(e)}`); }
        }
        out.push('', anyOk ? '➽ yt-dlp works, so .play should work.' : '➽ yt-dlp failed everywhere. If you see "not a bot", add a cookies.txt or install ab-downloader.');
        return m.reply(box('🔧 𝗣𝗟𝗔𝗬 𝗖𝗛𝗘𝗖𝗞', ...out));
    });
