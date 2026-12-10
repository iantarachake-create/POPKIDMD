'use strict';

// Anti-link for groups.
//   .antilink off | on | delete | warn | kick
//   .trustlink <link>            allow one specific link
//   .trustlink remove <link>     stop allowing it
//   .trustlink list              show allowed links
//   .setwarncount <number>       warns before auto-kick (warn mode)

const { cmd } = require('../arslan');
const antilink = require('../lib/antilink');

const ON = ['on', 'enable', 'enabled', 'true', '1', 'yes', 'delete'];
const OFF = ['off', 'disable', 'disabled', 'false', '0', 'no', 'stop'];

cmd({
    pattern: 'antilink',
    name: 'antilink',
    alias: ['antilinks'],
    category: 'Group',
    desc: 'Block links in the group — antilink off | on | warn | kick',
    group: true,
    admin: true,
    botAdmin: true,
    filename: __filename
}, async (sock, m) => {
    const s = antilink.getSettings(m.chat);
    let value = (m.text || '').toLowerCase().trim();
    if (ON.includes(value)) value = 'delete';
    if (OFF.includes(value)) value = 'off';

    if (antilink.MODES.includes(value)) {
        if (s.mode === value) return m.reply(`⚠️ Antilink is already set to *${value.toUpperCase()}*.`);

        antilink.setMode(m.chat, value);
        const desc =
            value === 'off' ? 'Links are now allowed.' :
            value === 'delete' ? 'Links will be deleted only. No warn or kick.' :
            value === 'warn' ? `Links will be deleted and the sender warned.\nAt *${s.warnLimit}* warns they are kicked.` :
            'Links = delete + instant kick.';
        await m.react('✅').catch(() => {});
        return m.reply(`🔗 Antilink set to *${value.toUpperCase()}*.\n${desc}`);
    }

    return m.reply(
        `🔗 *ANTILINK*\n\n` +
        `Current mode: *${s.mode.toUpperCase()}*\n` +
        `Warn limit: *${s.warnLimit}* warns before kick\n\n` +
        `*Usage:* ${m.prefix}antilink off | on | delete | warn | kick\n\n` +
        `• off — allow links\n` +
        `• on / delete — delete the link only\n` +
        `• warn — delete + warn the sender, auto-kick at *${s.warnLimit}* warns\n` +
        `• kick — delete + instant kick\n\n` +
        `Allow a specific link: ${m.prefix}trustlink <link>\n` +
        `This group's own invite link is always allowed.\n\n` +
        `Change the warn limit: ${m.prefix}setwarncount <number>\n` +
        `Example: ${m.prefix}setwarncount 5`
    );
});

cmd({
    pattern: 'trustlink',
    name: 'trustlink',
    alias: ['allowlink'],
    category: 'Group',
    desc: 'Allow a link past antilink — trustlink <link>',
    group: true,
    admin: true,
    filename: __filename
}, async (sock, m) => {
    const [first, ...rest] = m.args;
    const sub = (first || '').toLowerCase();

    if (sub === 'list') {
        const { trusted } = antilink.getSettings(m.chat);
        return m.reply(trusted.length
            ? `✅ *Trusted links*\n\n${trusted.map((l, i) => `${i + 1}. ${l}`).join('\n')}`
            : 'No trusted links yet.');
    }

    if (sub === 'remove' || sub === 'del') {
        const link = rest.join(' ');
        if (!link) return m.reply(`Usage: ${m.prefix}trustlink remove <link>`);
        return m.reply(antilink.removeTrusted(m.chat, link) ? '✅ Link removed from the trusted list.' : '❌ That link is not in the trusted list.');
    }

    const link = (m.text || '').trim();
    if (!link) {
        return m.reply(`Usage:\n${m.prefix}trustlink <link>\n${m.prefix}trustlink remove <link>\n${m.prefix}trustlink list`);
    }
    return m.reply(antilink.addTrusted(m.chat, link) ? `✅ Trusted: ${link}\nAnyone can post links starting with this.` : '⚠️ That link is already trusted.');
});

cmd({
    pattern: 'setwarncount',
    name: 'setwarncount',
    alias: ['setwarnlimit', 'warnlimit'],
    category: 'Group',
    desc: 'Warns before auto-kick — setwarncount <number>',
    group: true,
    admin: true,
    filename: __filename
}, async (sock, m) => {
    const n = parseInt(m.args[0], 10);
    if (!Number.isInteger(n) || n < 1 || n > 20) {
        return m.reply(`Usage: ${m.prefix}setwarncount <1-20>\nCurrent: *${antilink.getSettings(m.chat).warnLimit}*`);
    }
    antilink.setWarnLimit(m.chat, n);
    return m.reply(`✅ Warn limit set to *${n}*. Users are kicked at ${n} warns.`);
});
