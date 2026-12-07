'use strict';

const { cmd } = require('../arslan');
const { jidNum, localTime } = require('../lib/utils');

cmd({
    pattern: 'tagall',
    name: 'tagall',
    alias: ['everyone'],
    category: 'Group',
    desc: 'Mention every group member',
    group: true,
    admin: true,
    filename: __filename
}, async (sock, m) => {
    const ids = m.participants.map((p) => p.id);
    const text =
        `📢 *TAG ALL*\n\n💬 ${m.text || 'No message'}\n\n` +
        ids.map((id, i) => `${i + 1}. @${jidNum(id)}`).join('\n');
    await sock.sendMessage(m.chat, { text, mentions: ids }, { quoted: m.raw });
});

cmd({
    pattern: 'hidetag',
    name: 'hidetag',
    alias: ['tag'],
    category: 'Group',
    desc: 'Send a message that silently mentions everyone',
    group: true,
    admin: true,
    filename: __filename
}, async (sock, m) => {
    const text = m.text || (m.quoted && m.quoted.body) || '';
    if (!text) return m.reply(`Usage: ${m.prefix}hidetag <message>`);
    await sock.sendMessage(m.chat, { text, mentions: m.participants.map((p) => p.id) });
});

cmd({
    pattern: 'kick',
    name: 'kick',
    alias: ['remove'],
    category: 'Group',
    desc: 'Remove a member (reply / mention / number)',
    group: true,
    admin: true,
    botAdmin: true,
    filename: __filename
}, async (sock, m) => {
    const target = m.getTarget();
    if (!target) return m.reply('❌ Reply to, mention, or type the number of the member.');
    if (jidNum(target) === jidNum(sock.user.id)) return m.reply('❌ I cannot remove myself.');
    await sock.groupParticipantsUpdate(m.chat, [target], 'remove');
    await m.reply(`✅ Removed @${jidNum(target)}`, { mentions: [target] });
});

cmd({
    pattern: 'add',
    name: 'add',
    category: 'Group',
    desc: 'Add a member by number',
    group: true,
    admin: true,
    botAdmin: true,
    filename: __filename
}, async (sock, m) => {
    const num = m.text.replace(/\D/g, '');
    if (num.length < 7) return m.reply(`Usage: ${m.prefix}add 254712345678`);
    const res = await sock.groupParticipantsUpdate(m.chat, [`${num}@s.whatsapp.net`], 'add');
    const status = res && res[0] && String(res[0].status);
    if (status === '200') return m.reply(`✅ Added +${num}`);
    if (status === '403') return m.reply('⚠️ User has privacy settings on — send them the invite link instead.');
    if (status === '409') return m.reply('ℹ️ User is already in the group.');
    await m.reply(`⚠️ Could not add the user (status ${status || 'unknown'}).`);
});

cmd({
    pattern: 'promote',
    name: 'promote',
    category: 'Group',
    desc: 'Make a member admin',
    group: true,
    admin: true,
    botAdmin: true,
    filename: __filename
}, async (sock, m) => {
    const target = m.getTarget();
    if (!target) return m.reply('❌ Reply to, mention, or type the number of the member.');
    await sock.groupParticipantsUpdate(m.chat, [target], 'promote');
    await m.reply(`⬆️ @${jidNum(target)} is now an admin`, { mentions: [target] });
});

cmd({
    pattern: 'demote',
    name: 'demote',
    category: 'Group',
    desc: 'Remove admin rights from a member',
    group: true,
    admin: true,
    botAdmin: true,
    filename: __filename
}, async (sock, m) => {
    const target = m.getTarget();
    if (!target) return m.reply('❌ Reply to, mention, or type the number of the member.');
    await sock.groupParticipantsUpdate(m.chat, [target], 'demote');
    await m.reply(`⬇️ @${jidNum(target)} is no longer an admin`, { mentions: [target] });
});

cmd({
    pattern: 'link',
    name: 'link',
    alias: ['grouplink', 'invite'],
    category: 'Group',
    desc: 'Get the group invite link',
    group: true,
    admin: true,
    botAdmin: true,
    filename: __filename
}, async (sock, m) => {
    const code = await sock.groupInviteCode(m.chat);
    await m.reply(`🔗 https://chat.whatsapp.com/${code}`);
});

cmd({
    pattern: 'revoke',
    name: 'revoke',
    alias: ['resetlink'],
    category: 'Group',
    desc: 'Reset the group invite link',
    group: true,
    admin: true,
    botAdmin: true,
    filename: __filename
}, async (sock, m) => {
    await sock.groupRevokeInvite(m.chat);
    await m.reply('✅ Group invite link has been reset.');
});

cmd({
    pattern: 'mute',
    name: 'mute',
    alias: ['close'],
    category: 'Group',
    desc: 'Only admins can send messages',
    group: true,
    admin: true,
    botAdmin: true,
    filename: __filename
}, async (sock, m) => {
    await sock.groupSettingUpdate(m.chat, 'announcement');
    await m.reply('🔇 Group muted — only admins can send messages.');
});

cmd({
    pattern: 'unmute',
    name: 'unmute',
    alias: ['open'],
    category: 'Group',
    desc: 'Everyone can send messages',
    group: true,
    admin: true,
    botAdmin: true,
    filename: __filename
}, async (sock, m) => {
    await sock.groupSettingUpdate(m.chat, 'not_announcement');
    await m.reply('🔊 Group unmuted — everyone can send messages.');
});

cmd({
    pattern: 'groupinfo',
    name: 'groupinfo',
    alias: ['ginfo'],
    category: 'Group',
    desc: 'Show information about this group',
    group: true,
    filename: __filename
}, async (sock, m) => {
    const g = m.groupMetadata;
    const admins = m.participants.filter((p) => p.admin).length;
    const created = g.creation ? localTime(new Date(g.creation * 1000)) : 'unknown';
    await m.reply(
        `👥 *${g.subject}*\n\n` +
        `• Members : ${m.participants.length}\n` +
        `• Admins : ${admins}\n` +
        `• Created : ${created}\n` +
        `• ID : ${g.id}\n\n` +
        `📝 ${g.desc || 'No description'}`
    );
});
