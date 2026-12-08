'use strict';

const { cmd } = require('../arslan');
const { resolvePinterestSearch, resolvePinterestPin, urlFrom, sendMedia } = require('../lib/dl');

const HOST = /(pinterest\.[a-z.]+|pin\.it)\//i;
const RESULTS = 5;   // images sent per search

cmd({
    pattern: 'pinterest',
    name: 'pinterest',
    alias: ['pin', 'pindl', 'pinterestdl'],
    category: 'Download',
    desc: 'Search Pinterest images or download a pin — pinterest <search | link>',
    filename: __filename
}, async (sock, m) => {
    const input = (m.text || (m.quoted && m.quoted.body) || '').trim();
    if (!input) return m.reply(`📌 *Usage:*\n${m.prefix}pinterest <search words>\n${m.prefix}pinterest <pin link>\n\nExample: ${m.prefix}pinterest aesthetic wallpapers`);

    await m.react('🔎').catch(() => {});
    const url = urlFrom(m, HOST);

    try {
        // ── a pin link: download it ──────────────────────────────────
        if (url) {
            const pin = await resolvePinterestPin(url);
            await m.react('⬇️').catch(() => {});
            await sendMedia(sock, m, {
                link: pin.video || pin.image,
                kind: pin.video ? 'video' : 'image',
                caption: `📌 *${pin.title}*`,
                fileName: pin.video ? 'pinterest.mp4' : 'pinterest.jpg'
            });
            return m.react('✅').catch(() => {});
        }

        // ── a search: send the top results ───────────────────────────
        const results = await resolvePinterestSearch(input);
        await m.react('⬇️').catch(() => {});
        let sent = 0;
        for (const [i, r] of results.slice(0, RESULTS + 3).entries()) {
            if (sent >= RESULTS) break;
            try {
                await sendMedia(sock, m, {
                    link: r.image, kind: 'image',
                    caption: sent === 0 ? `📌 *${input}*\n_${results.length} results — showing ${Math.min(RESULTS, results.length)}_` : ''
                });
                sent++;
            } catch (_) { /* skip a dead image and try the next one */ }
        }
        if (!sent) throw new Error('none of the images could be downloaded');
        await m.react('✅').catch(() => {});
    } catch (e) {
        await m.react('❌').catch(() => {});
        await m.reply(`❌ Pinterest failed.\n\n_${String(e.message).slice(0, 300)}_`);
    }
});
