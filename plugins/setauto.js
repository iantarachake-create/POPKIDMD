'use strict';
const { cmd } = require('../arslan');
const settings = require('../lib/settings');
const { defineToggle } = require('../lib/toggle');
const { P, isOwner, box, parseOnOff, digits, numberOf, deliveryJid, once, unwrap } = require('../lib/cmdutil');

const CAT = 'Settings';

/* ═══════════════════ simple on/off features that index.js already understands ═══════════════════ */
defineToggle('autoreactchannel', 'autoreactchannel', 'Auto react to channel posts', { filename: __filename, react: '📢',
    help: [`➽ Emojis: ${P()}setchannelreactemoji ❤️ 🔥`] });
defineToggle('alwaysonline', 'alwaysonline', 'Always online', {
    filename: __filename, react: '🟢',
    after: async (sock, m, v) => { try { await sock.sendPresenceUpdate(v ? 'available' : 'unavailable'); } catch {} }
});

/* ═══════════════════ typing / recording indicators (persisted, share global.presenceMode) ═══════════════════ */
function presenceCommand(name, mode, label) {
    cmd({ pattern: name, name, category: CAT, desc: `${label}: on/off`, react: '⌨️', filename: __filename },
    async (sock, m, args) => {
        if (!isOwner(m)) return m.reply('❌ Owner only.');
        const v = parseOnOff(args[0]);
        const cur = settings.get('presence');
        if (v === null) return m.reply(`⚙️ ${label}: ${cur === mode ? '✅ ON' : '❌ OFF'}\nUsage: ${P()}${name} on|off\n(current presence mode: ${cur})`);
        if (v) settings.set('presence', mode);
        else if (cur === mode) settings.set('presence', 'none');
        return m.reply(`✅ ${label} turned ${v ? 'ON' : 'OFF'}.`);
    });
}
presenceCommand('autotype', 'typing', 'Auto typing');
presenceCommand('autorecord', 'recording', 'Auto recording');
presenceCommand('autorecordtyping', 'both', 'Auto recording + typing');

/* ═══════════════════ custom emojis ═══════════════════ */
function emojiCommand(name, key, label) {
    cmd({ pattern: name, name, category: CAT, desc: `Set ${label} emojis: .${name} ❤️ 🔥 😍 | reset`, react: '😀', filename: __filename },
    async (sock, m, args) => {
        if (!isOwner(m)) return m.reply('❌ Owner only.');
        const text = args.join(' ').trim();
        if (!text) return m.reply(`❌ Usage: ${P()}${name} ❤️ 🔥 😍   (several = random)\n➽ ${P()}${name} reset\n➽ Current: ${settings.get(key) || 'default random set'}`);
        if (text.toLowerCase() === 'reset') { settings.reset(key); return m.reply(`✅ ${label} emojis reset to default.`); }
        const saved = settings.set(key, text);
        return m.reply(`✅ ${label} emojis: ${saved}`);
    });
}
emojiCommand('setchannelreactemoji', 'channelemoji', 'channel reaction');

/* ═══════════════════ where saved things go ═══════════════════ */
cmd({ pattern: 'autosend', name: 'autosend', category: CAT, desc: 'Choose where saved statuses / revealed view-once go: me | here | <number> | group id', react: '📤', filename: __filename },
async (sock, m, args) => {
    if (!isOwner(m)) return m.reply('❌ Owner only.');
    const a = (args[0] || '').toLowerCase();
    if (!a) {
        return m.reply(box('𝗔𝗨𝗧𝗢𝗦𝗘𝗡𝗗', [
            `➽ Now sending to: ${settings.get('sendto') || 'your own chat (default)'}`,
            `➽ ${P()}autosend me      → your own chat`,
            `➽ ${P()}autosend here    → this chat`,
            `➽ ${P()}autosend 2547xxxxxxxx`,
            '➽ Used by: autosavestatus, autosaverepliedstatus,',
            '➽ antideletestatus and antiviewonce'
        ]));
    }
    if (a === 'me' || a === 'off' || a === 'default') { settings.reset('sendto'); return m.reply('✅ Saved items go to your own chat.'); }
    let jid;
    if (a === 'here') jid = m.from;
    else if (/@(s\.whatsapp\.net|g\.us)$/.test(a)) jid = a;
    else if (digits(a).length >= 7) jid = `${digits(a)}@s.whatsapp.net`;
    else return m.reply('❌ Use: me, here, a number with country code, or a group id.');
    settings.set('sendto', jid);
    return m.reply(`✅ Saved items now go to ${jid.endsWith('@g.us') ? 'that group' : '+' + numberOf(jid)}.`);
});

async function resolvePn(sock, jid) {
    if (!jid) return '';
    if (!String(jid).endsWith('@lid')) return numberOf(jid);
    try {
        const pn = await sock?.signalRepository?.lidMapping?.getPNForLID?.(jid);
        if (pn) return numberOf(pn);
    } catch { /* ignore */ }
    return numberOf(jid);
}

const guard = once();
const hook = cmd({ pattern: '__setauto_hook', name: '__setauto_hook', hidden: true, category: CAT, filename: __filename }, async () => {});

hook.onMessage = async (sock, m) => {
    if (!guard(m)) return false;
    const raw = m.raw;
    if (!raw || !raw.message) return false;

    /* ─── "recording + typing" presence ─── */
    if (!raw.key.fromMe && global.presenceMode === 'both' && m.from) {
        try {
            await sock.sendPresenceUpdate('composing', m.from);
            setTimeout(() => sock.sendPresenceUpdate('recording', m.from).catch(() => {}), 2500);
        } catch { /* ignore */ }
    }

    /* ─── auto block by country code ─── */
    if (!m.isGroup && !raw.key.fromMe && !m.isOwner && !m.isDev && settings.get('autoblock')) {
        const codes = settings.list('countrycodes');
        if (codes.length) {
            const resolved = await resolvePn(sock, m.sender);
            // an @lid that could not be turned into a phone number must never be matched against country codes
            const real = String(m.sender).endsWith('@lid') && resolved === numberOf(m.sender) ? '' : resolved;
            if (real && codes.some(c => real.startsWith(c))) {
                try {
                    await sock.updateBlockStatus(m.sender, 'block');
                    console.log(`⛔ autoblock: blocked +${real}`);
                } catch (e) { console.log('autoblock failed:', e.message); }
                return true;
            }
        }
    }
    return false;
};

/* ═══════════════════ autoblock + country codes ═══════════════════ */
defineToggle('autoblock', 'autoblock', 'Auto-block by country code', { filename: __filename, react: '⛔',
    help: [`➽ Blocks private messages from numbers starting with a listed code.`, `➽ Add codes: ${P()}addcountrycode 212 91`] });

cmd({ pattern: 'addcountrycode', name: 'addcountrycode', category: CAT, desc: 'Add country codes to block: .addcountrycode 212 91', react: '➕', filename: __filename },
async (sock, m, args) => {
    if (!isOwner(m)) return m.reply('❌ Owner only.');
    const codes = args.join(' ').split(/[\s,]+/).map(c => digits(c)).filter(c => c.length >= 1 && c.length <= 4);
    if (!codes.length) return m.reply(`❌ Usage: ${P()}addcountrycode 212 91 234   (digits only, no +)`);
    const mine = numberOf(sock.user?.id || '');
    const own = codes.filter(c => mine.startsWith(c));
    if (own.length) return m.reply(`❌ Refused: ${own.join(', ')} matches YOUR OWN number, which would block almost everyone you know.`);
    const l = settings.list('countrycodes');
    const added = codes.filter(c => !l.includes(c));
    l.push(...added); settings.save();
    return m.reply(`✅ Added: ${added.join(', ') || 'nothing new'}\n${settings.get('autoblock') ? '' : `⚠️ Autoblock is OFF. Turn on: ${P()}autoblock on`}`.trim());
});
cmd({ pattern: 'delcountrycode', name: 'delcountrycode', category: CAT, desc: 'Remove a blocked country code (or "all")', react: '➖', filename: __filename },
async (sock, m, args) => {
    if (!isOwner(m)) return m.reply('❌ Owner only.');
    const l = settings.list('countrycodes');
    if ((args[0] || '').toLowerCase() === 'all') { const n = l.length; l.length = 0; settings.save(); return m.reply(`✅ Removed ${n} code(s).`); }
    const codes = args.join(' ').split(/[\s,]+/).map(c => digits(c)).filter(Boolean);
    if (!codes.length) return m.reply(`❌ Usage: ${P()}delcountrycode 212   or   all`);
    let n = 0;
    for (const c of codes) { const i = l.indexOf(c); if (i >= 0) { l.splice(i, 1); n++; } }
    settings.save();
    return m.reply(n ? `✅ Removed ${n} code(s).` : 'ℹ️ None of those codes were listed.');
});
cmd({ pattern: 'listcountrycode', name: 'listcountrycode', alias: ['listcountrycodes'], category: CAT, desc: 'Show blocked country codes', react: '📋', filename: __filename },
async (sock, m) => {
    if (!isOwner(m)) return m.reply('❌ Owner only.');
    const l = settings.list('countrycodes');
    return m.reply(box('𝗖𝗢𝗨𝗡𝗧𝗥𝗬 𝗖𝗢𝗗𝗘𝗦', [`➽ Autoblock: ${settings.get('autoblock') ? '✅ ON' : '❌ OFF'}`, ...(l.length ? l.map(c => `➽ +${c}`) : ['➽ None'])]));
});

/* ═══════════════════ anti-call message ═══════════════════ */
const DEFAULT_CALL_MSG = '┏▣ ◈ *𝗔𝗡𝗧𝗜 𝗖𝗔𝗟𝗟* ◈\n┃\n┃🚫 Calls are disabled for this bot.\n┃\n┗▣';

cmd({ pattern: 'setanticallmsg', name: 'setanticallmsg', category: CAT, desc: 'Set the message sent to people who call the bot', react: '📵', filename: __filename },
async (sock, m, args) => {
    if (!isOwner(m)) return m.reply('❌ Owner only.');
    const text = args.join(' ').trim() || m.quoted?.body?.trim();
    if (!text) return m.reply(`❌ Usage: ${P()}setanticallmsg <message>\n➽ Turn the feature on with ${P()}anticall on`);
    settings.set('anticallmsg', text);
    return m.reply(`✅ Anti-call message saved.${global.antiCall ? '' : `\n⚠️ Anti-call is OFF — enable it: ${P()}anticall on`}\nPreview: ${P()}testanticallmsg`);
});
cmd({ pattern: 'delanticallmsg', name: 'delanticallmsg', category: CAT, desc: 'Restore the default anti-call message', react: '🗑️', filename: __filename },
async (sock, m) => {
    if (!isOwner(m)) return m.reply('❌ Owner only.');
    if (!settings.get('anticallmsg')) return m.reply('ℹ️ No custom message is set (already default).');
    settings.reset('anticallmsg');
    return m.reply('✅ Custom anti-call message deleted. Default restored.');
});
cmd({ pattern: 'showanticallmsg', name: 'showanticallmsg', category: CAT, desc: 'Show the current anti-call message', react: '👁️', filename: __filename },
async (sock, m) => {
    if (!isOwner(m)) return m.reply('❌ Owner only.');
    return m.reply(`📵 *Anti-call is ${global.antiCall ? 'ON' : 'OFF'}*\n\n${settings.get('anticallmsg') || DEFAULT_CALL_MSG}`);
});
cmd({ pattern: 'testanticallmsg', name: 'testanticallmsg', category: CAT, desc: 'Send yourself a preview of the anti-call message', react: '🧪', filename: __filename },
async (sock, m) => {
    if (!isOwner(m)) return m.reply('❌ Owner only.');
    await m.reply('🧪 This is exactly what a caller would receive:');
    return sock.sendMessage(m.from, { text: settings.get('anticallmsg') || DEFAULT_CALL_MSG });
});
