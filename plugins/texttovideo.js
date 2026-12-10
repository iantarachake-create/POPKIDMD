'use strict';

// Turn text into a video (self-contained).
//   .texttovideo <prompt>              → portrait video
//   .texttovideo landscape <prompt>    → landscape video

const { cmd } = require('../arslan');

const NYX_BASE = 'https://apis.nyxtechs.net';
const NYX_KEY = process.env.NYX_API_KEY || 'nyxapis';

const POLL_EVERY = 8000;      // ms between status checks
const POLL_MAX = 45;          // 45 x 8s = 6 minutes
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function nyxJson(path, params, timeout = 30000) {
    const qs = new URLSearchParams({ apikey: NYX_KEY, ...params }).toString();
    const res = await fetch(`${NYX_BASE}${path}?${qs}`, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(timeout)
    });
    const text = await res.text();
    let data;
    try {
        data = JSON.parse(text);
    } catch {
        throw new Error(`Text-to-video API invalid JSON (HTTP ${res.status})`);
    }
    if (!res.ok || data?.success === false) {
        throw new Error(data?.error || data?.message || `Text-to-video API HTTP ${res.status}`);
    }
    return data;
}

/** Find a video link anywhere in the status response. */
function findVideoUrl(obj, depth = 0) {
    if (!obj || depth > 4) return null;
    if (typeof obj === 'string') return /^https?:\/\//i.test(obj) ? obj : null;
    if (typeof obj !== 'object') return null;

    const keys = ['video_url', 'videoUrl', 'video', 'url', 'download_url', 'result', 'output', 'data'];
    for (const k of keys) {
        if (k in obj) {
            const found = findVideoUrl(obj[k], depth + 1);
            if (found) return found;
        }
    }
    for (const v of Object.values(obj)) {
        const found = findVideoUrl(v, depth + 1);
        if (found) return found;
    }
    return null;
}

async function generateVideo(prompt, aspect) {
    const start = await nyxJson('/api/ai/text-to-video', { prompt, aspect });
    const jobId = start.job_id;
    if (!jobId) throw new Error('No job id returned');

    for (let i = 0; i < POLL_MAX; i++) {
        await sleep(POLL_EVERY);

        let st;
        try {
            st = await nyxJson('/api/ai/text-to-video/status', { job_id: jobId });
        } catch (e) {
            // a failed status call can be a hiccup — keep polling, give up on the last try
            if (i === POLL_MAX - 1) throw e;
            continue;
        }

        const status = String(st.status || '').toLowerCase();
        if (['failed', 'error', 'cancelled', 'canceled'].includes(status)) {
            throw new Error(st.error || st.message || 'Video generation failed');
        }

        const url = findVideoUrl(st);
        if (url && !['pending', 'processing', 'queued', 'running', 'in_progress'].includes(status)) {
            return { url, jobId };
        }
    }
    throw new Error('Timed out waiting for the video (job ' + jobId + ')');
}

cmd({
    pattern: 'texttovideo',
    name: 'texttovideo',
    alias: ['t2v', 'ttv', 'text2video'],
    category: 'AI',
    desc: 'Turn text into a video — texttovideo <prompt>',
    filename: __filename
}, async (sock, m) => {
    let input = (m.text || (m.quoted && m.quoted.body) || '').trim();

    let aspect = 'VIDEO_ASPECT_RATIO_PORTRAIT';
    const land = input.match(/^(landscape|land)\s+/i);
    if (land) {
        aspect = 'VIDEO_ASPECT_RATIO_LANDSCAPE';
        input = input.slice(land[0].length).trim();
    }

    if (!input) {
        return m.reply(`🎬 *Usage:* ${m.prefix}texttovideo <describe the video>\n\nExample: ${m.prefix}texttovideo A sunset over the ocean with waves crashing\nFor wide video: ${m.prefix}texttovideo landscape <prompt>`);
    }

    await m.react('🎬').catch(() => {});
    await m.reply('⏳ Generating your video… this can take a few minutes.');

    try {
        const { url } = await generateVideo(input, aspect);
        await sock.sendMessage(m.chat, {
            video: { url },
            caption: `🎬 ${input.slice(0, 200)}`
        }, { quoted: m.raw });
        await m.react('✅').catch(() => {});
    } catch (e) {
        await m.react('❌').catch(() => {});
        await m.reply(`❌ Video generation failed.\n\n_${String(e.message).slice(0, 300)}_`);
    }
});
