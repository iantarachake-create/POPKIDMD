'use strict';

// Upload media to catbox.moe and get a link.
//   Send media with the caption ".url" — or reply to media with ".url"

const { cmd } = require('../arslan');
const { loadBaileys } = require('../lib/baileys');
const { baileysLogger } = require('../lib/logger');

const KINDS = {
    imageMessage: 'image',
    videoMessage: 'video',
    audioMessage: 'audio',
    documentMessage: 'document',
    stickerMessage: 'sticker'
};

function fmtSize(bytes) {
    if (!bytes) return '0 B';
    const s = ['B', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(1024));
    return `${(bytes / Math.pow(1024, i)).toFixed(2)} ${s[i]}`;
}

/** Find the media: the message itself first, then the replied-to message. */
function findMedia(m) {
    if (KINDS[m.type]) {
        return { content: m.message[m.type], kind: KINDS[m.type], key: m.key, message: m.message };
    }
    const q = m.quoted;
    if (q && KINDS[q.type]) {
        return { content: q.message[q.type], kind: KINDS[q.type], key: q.key, message: q.message };
    }
    return null;
}

async function download(sock, media) {
    const B = await loadBaileys();
    try {
        const stream = await B.downloadContentFromMessage(media.content, media.kind);
        const chunks = [];
        for await (const c of stream) chunks.push(c);
        const buf = Buffer.concat(chunks);
        if (buf.length) return buf;
    } catch (_) { /* try the full download */ }

    return B.downloadMediaMessage(
        { key: media.key, message: media.message },
        'buffer',
        {},
        { logger: baileysLogger, reuploadRequest: sock.updateMediaMessage }
    );
}

cmd({
    pattern: 'url',
    name: 'url',
    alias: ['catbox', 'cb', 'tourl', 'catboxupload', 'uploadcatbox', 'catboxmoe', 'cbupload'],
    category: 'Tools',
    desc: 'Upload media to catbox.moe and get a permanent link',
    filename: __filename
}, async (sock, m) => {
    await m.react('⌛').catch(() => {});

    try {
        const media = findMedia(m);
        if (!media) {
            await m.react('❌').catch(() => {});
            return m.reply('📎 Reply to a media message to upload it to Catbox.');
        }

        const buff = await download(sock, media);
        const mime = media.content.mimetype || 'application/octet-stream';
        const ext = mime.split('/')[1]?.split(';')[0]?.replace('jpeg', 'jpg') || 'bin';
        const filename = `toxic_${Date.now()}.${ext}`;
        const size = fmtSize(buff.length);

        await m.reply(`⏳ Uploading ${filename} (${size}) to Catbox...`);

        let url = null;
        let permanent = true;

        try {
            const form = new FormData();
            form.append('reqtype', 'fileupload');
            form.append('fileToUpload', new Blob([buff], { type: mime }), filename);

            const res = await fetch('https://catbox.moe/user/api.php', {
                method: 'POST',
                body: form,
                headers: { 'User-Agent': 'ToxicMD/1.0' }
            });

            const text = (await res.text()).trim();
            if (text.startsWith('https://files.catbox.moe/')) {
                url = text;
            } else {
                throw new Error(`Catbox error: ${text}`);
            }
        } catch (primaryErr) {
            try {
                const fallbackForm = new FormData();
                fallbackForm.append('reqtype', 'fileupload');
                fallbackForm.append('time', '72h');
                fallbackForm.append('fileToUpload', new Blob([buff], { type: mime }), filename);

                const fallbackRes = await fetch('https://litterbox.catbox.moe/resources/internals/api.php', {
                    method: 'POST',
                    body: fallbackForm,
                    headers: { 'User-Agent': 'ToxicMD/1.0' }
                });

                const fallbackText = (await fallbackRes.text()).trim();
                if (fallbackText.startsWith('https://litter.catbox.moe/')) {
                    url = fallbackText;
                    permanent = false;
                } else {
                    throw new Error(`Litterbox error: ${fallbackText}`);
                }
            } catch (fallbackErr) {
                throw primaryErr;
            }
        }

        await m.reply(`✅ *Upload complete!*\n\n🔗 ${url}\n💾 ${size}\n\n${permanent ? '_Permanent link — never expires._' : '_Temporary link — expires in 72 hours (Catbox blocked this upload, used fallback host)._'}`);
        await m.react('✅').catch(() => {});
    } catch (err) {
        await m.react('❌').catch(() => {});
        await m.reply(`❌ Upload failed: ${err.message || err}`);
    }
});
