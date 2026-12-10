'use strict';

const { cmd } = require('../arslan');
const vv = require('../lib/vv');

cmd({
    pattern: 'vv',
    name: 'vv',
    alias: ['viewonce', 'retrieve', 'rvo', 'reveal'],
    category: 'Owner',
    desc: 'Save a view-once photo/video/voice note — reply to it with vv (sent to your own chat)',
    owner: true,
    filename: __filename
}, async (sock, m) => {
    if (!m.quoted) return m.reply(`👁️ *Usage:* reply to a view-once message with ${m.prefix}vv\n\nThe saved copy is sent to your own chat.\n\n⚡ Auto mode is *${vv.state.enabled ? 'ON' : 'OFF'}*: reply to a view-once with just an emoji and it is saved automatically (${m.prefix}vvauto on | off).`);

    const q = vv.quotedMedia(m.raw);
    if (!q) return m.reply("❌ That isn't a photo, video or voice note.");

    await m.react('⌛').catch(() => {});
    try {
        await vv.saveToSelf(sock, q, { isGroup: m.isGroup });
        await m.react('✅').catch(() => {});
    } catch (e) {
        await m.react('❌').catch(() => {});
        if (e.message === 'STRIPPED') {
            return m.reply("❌ I can't save this one — I never saw it arrive, so I don't have its media key.\n\nWhatsApp hides the media in replies, so the bot must be online *when the view-once is received*. Anything sent while the bot was offline (or before this update) can't be recovered.");
        }
        if (e.message === 'EMPTY') return m.reply("❌ Couldn't download it — the file came back empty.");
        return m.reply(`❌ Couldn't download it — WhatsApp has probably already removed it.\n\n_${String(e.message).slice(0, 120)}_`);
    }
});

cmd({
    pattern: 'vvauto',
    name: 'vvauto',
    alias: ['autovv', 'vvemoji'],
    category: 'Owner',
    desc: 'Auto-save view-once when you reply to it with an emoji — vvauto on | off',
    owner: true,
    filename: __filename
}, async (sock, m) => {
    const v = (m.args[0] || '').toLowerCase();
    if (v !== 'on' && v !== 'off') {
        return m.reply(`⚡ *View-once auto-save* is *${vv.state.enabled ? 'ON' : 'OFF'}*\n\nReply to a view-once message with any emoji (like 😂 or 👍) and it is sent to your own chat.\n\nUsage: ${m.prefix}vvauto on | off`);
    }
    vv.state.enabled = v === 'on';
    await m.reply(`✅ View-once auto-save turned *${v.toUpperCase()}* (resets on restart; set VV_EMOJI=off to start disabled).`);
});
