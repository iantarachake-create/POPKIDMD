'use strict';

const { cmd } = require('../arslan');
const { makePhotoEdit, enhanceImage, makeCanvas } = require('../lib/toxicapi');
const { uploadImage, imageFromMessage } = require('../lib/upload');
const { download } = require('../lib/ytdl');

/** Get the image the user sent / replied to, upload it, return a public URL. */
async function imageUrlFrom(sock, m) {
    const buf = await imageFromMessage(sock, m);
    if (!buf) return null;
    return uploadImage(buf);
}

async function sendResult(sock, m, url, caption) {
    const image = await download(url, { minBytes: 1000 });
    await sock.sendMessage(m.chat, { image, caption }, { quoted: m.raw });
}

cmd({
    pattern: 'enhance',
    name: 'enhance',
    alias: ['hd', 'remini', 'upscale'],
    category: 'AI',
    desc: 'Make a photo sharper / HD — reply to an image with enhance',
    filename: __filename
}, async (sock, m) => {
    await m.react('⌛').catch(() => {});
    try {
        const url = await imageUrlFrom(sock, m);
        if (!url) {
            await m.react('❌').catch(() => {});
            return m.reply(`🖼️ *Usage:* reply to an image with ${m.prefix}enhance`);
        }
        const out = await enhanceImage(url);
        await sendResult(sock, m, out, '✨ *Enhanced*');
        await m.react('✅').catch(() => {});
    } catch (e) {
        await m.react('❌').catch(() => {});
        await m.reply(`❌ Could not enhance the image.\n\n_${String(e.message).slice(0, 200)}_`);
    }
});

cmd({
    pattern: 'edit',
    name: 'edit',
    alias: ['photoedit', 'editimage', 'nano'],
    category: 'AI',
    desc: 'Edit a photo with AI — reply to an image: edit <what to change>',
    filename: __filename
}, async (sock, m) => {
    const prompt = (m.text || '').trim();
    if (!prompt) return m.reply(`🎨 *Usage:* reply to an image with\n${m.prefix}edit <what to change>\n\nExample: ${m.prefix}edit make the background a sunset`);

    await m.react('⌛').catch(() => {});
    try {
        const url = await imageUrlFrom(sock, m);
        if (!url) {
            await m.react('❌').catch(() => {});
            return m.reply(`🖼️ Reply to an image (or send one with the command), e.g. ${m.prefix}edit make it black and white`);
        }
        const out = await makePhotoEdit(url, prompt);
        await sendResult(sock, m, out, `🎨 *${prompt.slice(0, 100)}*`);
        await m.react('✅').catch(() => {});
    } catch (e) {
        await m.react('❌').catch(() => {});
        await m.reply(`❌ Could not edit the image.\n\n_${String(e.message).slice(0, 200)}_`);
    }
});

cmd({
    pattern: 'fakedev',
    name: 'fakedev',
    alias: ['devcard'],
    category: 'AI',
    desc: 'Make a developer card with a profile picture — fakedev <name> (reply/mention for someone else)',
    filename: __filename
}, async (sock, m) => {
    const name = (m.text || '').replace(/@\d+/g, '').trim() || m.pushName || 'POPKID-MD';
    const target = m.getTarget() || m.sender;
    await m.react('⌛').catch(() => {});
    try {
        let avatar;
        try { avatar = await sock.profilePictureUrl(target, 'image'); } catch (_) { throw new Error('no profile picture found (or it is private)'); }
        const image = await makeCanvas(avatar, name);
        await sock.sendMessage(m.chat, { image, caption: `🪪 *${name}*` }, { quoted: m.raw });
        await m.react('✅').catch(() => {});
    } catch (e) {
        await m.react('❌').catch(() => {});
        await m.reply(`❌ Could not make the card.\n\n_${String(e.message).slice(0, 200)}_`);
    }
});
