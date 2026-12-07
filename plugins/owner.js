'use strict';

const { cmd } = require('../arslan');
const config = require('../lib/config');
const { jidNum } = require('../lib/utils');

cmd({
    pattern: 'owner',
    name: 'owner',
    alias: ['creator', 'dev'],
    category: 'General',
    desc: 'Send the owner contact',
    filename: __filename
}, async (sock, m) => {
    const number = config.owners[0] || jidNum(sock.user.id);
    const vcard =
        'BEGIN:VCARD\n' +
        'VERSION:3.0\n' +
        `FN:${config.botName} Owner\n` +
        `TEL;type=CELL;type=VOICE;waid=${number}:+${number}\n` +
        'END:VCARD';
    await sock.sendMessage(m.chat, {
        contacts: { displayName: `${config.botName} Owner`, contacts: [{ vcard }] }
    }, { quoted: m.raw });
});

cmd({
    pattern: 'mode',
    name: 'mode',
    category: 'Owner',
    desc: 'Switch bot mode: public / private',
    owner: true,
    filename: __filename
}, async (sock, m) => {
    const v = (m.args[0] || '').toLowerCase();
    if (!['public', 'private'].includes(v)) {
        return m.reply(`🌐 Current mode: *${config.mode}*\n\nUsage: ${m.prefix}mode public | private`);
    }
    config.mode = v;
    await m.reply(`✅ Mode set to *${v}* (resets to the MODE variable on restart).`);
});

cmd({
    pattern: 'setprefix',
    name: 'setprefix',
    category: 'Owner',
    desc: 'Change the command prefix',
    owner: true,
    filename: __filename
}, async (sock, m) => {
    const v = m.args[0];
    if (!v) return m.reply(`Usage: ${m.prefix}setprefix <symbol>\nExample: ${m.prefix}setprefix !`);
    config.prefixes = [v];
    await m.reply(`✅ Prefix changed to *${v}* (resets to the PREFIX variable on restart).`);
});

cmd({
    pattern: 'restart',
    name: 'restart',
    alias: ['reboot'],
    category: 'Owner',
    desc: 'Restart the bot',
    owner: true,
    filename: __filename
}, async (sock, m) => {
    await m.reply('♻️ *Restarting...*');
    setTimeout(() => process.exit(0), 1500);
});

cmd({
    pattern: 'block',
    name: 'block',
    category: 'Owner',
    desc: 'Block a user (reply / mention / number)',
    owner: true,
    filename: __filename
}, async (sock, m) => {
    const target = m.isGroup ? m.getTarget() : (m.getTarget() || m.chat);
    if (!target) return m.reply('❌ Reply to, mention, or type the number of the user.');
    await sock.updateBlockStatus(target, 'block');
    await m.reply(`🚫 Blocked @${jidNum(target)}`, { mentions: [target] });
});

cmd({
    pattern: 'unblock',
    name: 'unblock',
    category: 'Owner',
    desc: 'Unblock a user (reply / mention / number)',
    owner: true,
    filename: __filename
}, async (sock, m) => {
    const target = m.isGroup ? m.getTarget() : (m.getTarget() || m.chat);
    if (!target) return m.reply('❌ Reply to, mention, or type the number of the user.');
    await sock.updateBlockStatus(target, 'unblock');
    await m.reply(`✅ Unblocked @${jidNum(target)}`, { mentions: [target] });
});

cmd({
    pattern: 'leave',
    name: 'leave',
    category: 'Owner',
    desc: 'Make the bot leave this group',
    owner: true,
    group: true,
    filename: __filename
}, async (sock, m) => {
    await m.reply('👋 Goodbye!');
    await sock.groupLeave(m.chat);
});
