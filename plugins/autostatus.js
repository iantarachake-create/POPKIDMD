'use strict';
/**
 * .autostatus — same command layout as KnightBot's:
 *   .autostatus            show settings
 *   .autostatus on|off     auto view statuses
 *   .autostatus react on|off   auto react to statuses
 * Uses the bot's existing persisted settings (autoviewstatus / autoreactstatus),
 * which index.js reads, so it stays in sync with .autoviewstatus / .autoreactstatus.
 */
const { cmd } = require('../arslan');
const settings = require('../lib/settings');
const { defineToggle } = require('../lib/toggle');
const { P, isOwner, box, parseOnOff, numberOf, deliveryJid, once, unwrap } = require('../lib/cmdutil');

cmd({
    pattern: 'autostatus',
    name: 'autostatus',
    category: 'Settings',
    aliases: ['autostatusview2'],
    description: 'Auto view / react to statuses: .autostatus on|off, .autostatus react on|off',
    filename: __filename
}, async (sock, m, args) => {
    if (!(isOwner(m) || m.raw?.key?.fromMe)) return m.reply('❌ This command can only be used by the owner!');

    const view = !!settings.get('autoviewstatus');
    const react = !!settings.get('autoreactstatus');
    const sub = String(args[0] || '').toLowerCase();

    if (!sub) {
        return m.reply(box('𝗣𝗢𝗣𝗞𝗜𝗗 𝗔𝗨𝗧𝗢 𝗦𝗧𝗔𝗧𝗨𝗦', [
            `➽ 📱 Auto Status View: ${view ? '✅ enabled' : '❌ disabled'}`,
            `➽ 💫 Status Reactions: ${react ? '✅ enabled' : '❌ disabled'}`,
            '',
            `➽ 💾 Auto Save Status: ${settings.get('autosavestatus') ? '✅ enabled' : '❌ disabled'}`,
            `➽ 💾 Save Replied Status: ${settings.get('autosaverepliedstatus') ? '✅ enabled' : '❌ disabled'}`,
            `➽ ♻️ Anti-Delete Status: ${settings.get('antideletestatus') ? '✅ enabled' : '❌ disabled'}`,
            '',
            `➽ ${P()}autostatus on / off`,
            `➽ ${P()}autostatus react on / off`,
            `➽ ${P()}setstatusemoji ❤️ 🔥 😍`,
            `➽ ${P()}autosavestatus on / off`,
            `➽ ${P()}autosaverepliedstatus on / off`,
            `➽ ${P()}antideletestatus on / off`
        ]));
    }

    if (sub === 'react') {
        const v = parseOnOff(args[1]);
        if (v === null) return m.reply(`❌ Please specify on/off for reactions!\nUse: ${P()}autostatus react on/off`);
        settings.set('autoreactstatus', v);
        return m.reply(v
            ? '💫 Status reactions have been enabled!\nBot will now react to status updates.'
            : '❌ Status reactions have been disabled!\nBot will no longer react to status updates.');
    }

    const v = parseOnOff(sub);
    if (v === null) {
        return m.reply(`❌ Invalid command! Use:\n${P()}autostatus on/off - Enable/disable auto status view\n${P()}autostatus react on/off - Enable/disable status reactions`);
    }
    settings.set('autoviewstatus', v);
    return m.reply(v
        ? '✅ Auto status view has been enabled!\nBot will now automatically view all contact statuses.'
        : '❌ Auto status view has been disabled!\nBot will no longer automatically view statuses.');
});


/* ═══════════════ extra status commands (moved here from setauto.js) ═══════════════ */
cmd({
    pattern: 'setstatusemoji',
    name: 'setstatusemoji',
    category: 'Settings',
    desc: 'Set status reaction emojis: .setstatusemoji ❤️ 🔥 😍 | reset',
    react: '😀',
    filename: __filename
}, async (sock, m, args) => {
    if (!(isOwner(m) || m.raw?.key?.fromMe)) return m.reply('❌ Owner only.');
    const text = args.join(' ').trim();
    if (!text) return m.reply(`❌ Usage: ${P()}setstatusemoji ❤️ 🔥 😍   (several = random)\n➽ ${P()}setstatusemoji reset\n➽ Current: ${settings.get('statusemoji') || 'default random set'}`);
    if (text.toLowerCase() === 'reset') { settings.reset('statusemoji'); return m.reply('✅ Status reaction emojis reset to default.'); }
    const saved = settings.set('statusemoji', text);
    return m.reply(`✅ Status reaction emojis: ${saved}`);
});

defineToggle('autosavestatus', 'autosavestatus', 'Auto save statuses', { filename: __filename, react: '💾',
    help: [`➽ Saved to your chat (change with ${P()}autosend)`] });
defineToggle('autosaverepliedstatus', 'autosaverepliedstatus', 'Auto save statuses you reply to', { filename: __filename, react: '💾',
    help: ['➽ When YOU reply to someone\'s status, I save that status for you.'] });
defineToggle('antideletestatus', 'antideletestatus', 'Anti-delete status', { filename: __filename, react: '♻️',
    help: ['➽ If someone deletes a status I already saw, I send it to you.'] });

const statusCache = new Map();
const MAX_CACHE = 400;

async function resolvePn(sock, jid) {
    if (!jid) return '';
    if (!String(jid).endsWith('@lid')) return numberOf(jid);
    try {
        const pn = await sock?.signalRepository?.lidMapping?.getPNForLID?.(jid);
        if (pn) return numberOf(pn);
    } catch { /* ignore */ }
    return numberOf(jid);
}

async function deliverStatus(sock, raw, title) {
    const u = unwrap(raw.message);
    const to = deliveryJid(sock);
    const poster = await resolvePn(sock, raw.key.participant);
    const head = `${title}\n➽ From: +${poster}`;
    const c = u.content || {};

    if (['imageMessage', 'videoMessage', 'audioMessage'].includes(u.type)) {
        const buffer = await global.downloadMediaMessage({ key: raw.key, message: u.msg }, 'buffer', {}, { reuploadRequest: sock.updateMediaMessage });
        if (u.type === 'audioMessage') {
            await sock.sendMessage(to, { audio: buffer, mimetype: c.mimetype || 'audio/mp4', ptt: !!c.ptt });
            return sock.sendMessage(to, { text: head });
        }
        const k = u.type === 'imageMessage' ? 'image' : 'video';
        return sock.sendMessage(to, { [k]: buffer, caption: `${head}${c.caption ? '\n➽ ' + c.caption : ''}` });
    }
    const text = c.text || (typeof c === 'string' ? c : '');
    if (text) return sock.sendMessage(to, { text: `${head}\n\n${text}` });
}

const guard = once();
const hook = cmd({ pattern: '__autostatus_hook', name: '__autostatus_hook', hidden: true, category: 'Settings', filename: __filename }, async () => {});

hook.onMessage = async (sock, m) => {
    if (!guard(m)) return false;
    const raw = m.raw;
    if (!raw || !raw.message) return false;

    /* statuses posted by others */
    if (m.from === 'status@broadcast') {
        if (raw.key.fromMe) return false;
        const u = unwrap(raw.message);

        // someone deleted a status
        if (u.type === 'protocolMessage' && u.content?.type === 0 && u.content?.key?.id) {
            if (settings.get('antideletestatus')) {
                const old = statusCache.get(u.content.key.id);
                if (old) {
                    try { await deliverStatus(sock, old, '♻️ *Deleted status recovered*'); }
                    catch (e) { console.log('antideletestatus failed:', e.message); }
                }
            }
            return false;
        }

        if (['imageMessage', 'videoMessage', 'audioMessage', 'extendedTextMessage', 'conversation'].includes(u.type)) {
            if (settings.get('antideletestatus')) {
                statusCache.set(raw.key.id, raw);
                if (statusCache.size > MAX_CACHE) statusCache.delete(statusCache.keys().next().value);
            }
            if (settings.get('autosavestatus')) {
                try { await deliverStatus(sock, raw, '💾 *Status saved*'); }
                catch (e) { console.log('autosavestatus failed:', e.message); }
            }
        }
        return false;
    }

    /* you replied to a status -> save it */
    if (raw.key.fromMe && settings.get('autosaverepliedstatus')) {
        const u = unwrap(raw.message);
        const ctx = u.ctx;
        if (ctx?.remoteJid === 'status@broadcast' && ctx.quotedMessage && ctx.stanzaId) {
            try {
                await deliverStatus(sock, {
                    key: { remoteJid: 'status@broadcast', id: ctx.stanzaId, participant: ctx.participant, fromMe: false },
                    message: ctx.quotedMessage
                }, '💾 *Replied status saved*');
            } catch (e) { console.log('autosaverepliedstatus failed:', e.message); }
        }
    }
    return false;
};
