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

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';

const errText = (e) => {
    const c = e && e.cause;
    const why = c && (c.code || c.message);
    return `${(e && e.message) || e}${why ? ` (${why})` : ''}`;
};

async function post(url, form) {
    return fetch(url, {
        method: 'POST',
        body: form,
        headers: { 'User-Agent': UA },
        signal: AbortSignal.timeout(60000)
    });
}

// Hosts are tried in order; the first one that works wins.
const HOSTS = [
    {
        name: 'Catbox',
        permanent: true,
        async up(buff, mime, filename) {
            const form = new FormData();
            form.append('reqtype', 'fileupload');
            form.append('fileToUpload', new Blob([buff], { type: mime }), filename);
            const text = (await (await post('https://catbox.moe/user/api.php', form)).text()).trim();
            if (!text.startsWith('https://files.catbox.moe/')) throw new Error(text.slice(0, 120));
            return text;
        }
    },
    {
        name: 'Litterbox',
        permanent: false,
        async up(buff, mime, filename) {
            const form = new FormData();
            form.append('reqtype', 'fileupload');
            form.append('time', '72h');
            form.append('fileToUpload', new Blob([buff], { type: mime }), filename);
            const text = (await (await post('https://litterbox.catbox.moe/resources/internals/api.php', form)).text()).trim();
            if (!text.startsWith('https://litter.catbox.moe/')) throw new Error(text.slice(0, 120));
            return text;
        }
    },
    {
        name: 'Uguu',
        permanent: false,
        async up(buff, mime, filename) {
            const form = new FormData();
            form.append('files[]', new Blob([buff], { type: mime }), filename);
            const data = await (await post('https://uguu.se/upload', form)).json();
            const link = data && data.files && data.files[0] && data.files[0].url;
            if (!link) throw new Error('no link returned');
            return link;
        }
    },
    {
        name: 'Tmpfiles',
        permanent: false,
        async up(buff, mime, filename) {
            const form = new FormData();
            form.append('file', new Blob([buff], { type: mime }), filename);
            const data = await (await post('https://tmpfiles.org/api/v1/upload', form)).json();
            const link = data && data.data && data.data.url;
            if (!link) throw new Error('no link returned');
            return link.replace('tmpfiles.org/', 'tmpfiles.org/dl/');
        }
    }
];

async function uploadAny(buff, mime, filename) {
    const errors = [];
    for (const host of HOSTS) {
        try {
            const url = await host.up(buff, mime, filename);
            return { url, permanent: host.permanent, host: host.name };
        } catch (e) {
            errors.push(`${host.name}: ${errText(e)}`);
        }
    }
    throw new Error(errors.join(' | '));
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

        const result = await uploadAny(buff, mime, filename);
        const url = result.url;
        const permanent = result.permanent;

        await m.reply(`✅ *Upload complete!*\n\n🔗 ${url}\n💾 ${size}\n\n${permanent ? '_Permanent link — never expires._' : `_Temporary link — it will expire (Catbox was unreachable, used ${result.host})._`}`);
        await m.react('✅').catch(() => {});
    } catch (err) {
        await m.react('❌').catch(() => {});
        await m.reply(`❌ Upload failed: ${err.message || err}`);
    }
});
