'use strict';

const { cmd } = require('../arslan');
const { resolveMediafire, urlFrom, sendMedia, safeName } = require('../lib/dl');

const HOST = /mediafire\.com/i;

cmd({
    pattern: 'mediafire',
    name: 'mediafire',
    alias: ['mf', 'mfdl', 'mediafiredl'],
    category: 'Download',
    desc: 'Download a MediaFire file (up to 100 MB) — mediafire <link>',
    filename: __filename
}, async (sock, m) => {
    const url = urlFrom(m, HOST);
    if (!url) return m.reply(`📁 *Usage:* ${m.prefix}mediafire <MediaFire link>`);

    await m.react('🔎').catch(() => {});
    let file;
    try {
        file = await resolveMediafire(url);
    } catch (e) {
        await m.react('❌').catch(() => {});
        return m.reply(`❌ Could not fetch that MediaFire link.\n\n_${String(e.message).slice(0, 300)}_`);
    }

    const name = safeName(file.name, 'file');
    try {
        await m.react('⬇️').catch(() => {});
        await sendMedia(sock, m, {
            link: file.link, kind: 'document', fileName: name,
            caption: `📁 *${name}*` + (file.size ? `\n📦 ${file.size}` : '')
        });
        await m.react('✅').catch(() => {});
    } catch (e) {
        await m.react('❌').catch(() => {});
        await m.reply(`❌ Failed to send the file: ${e.message}`);
    }
});
