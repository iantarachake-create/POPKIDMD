'use strict';

const { cmd } = require('../arslan');
const config = require('../lib/config');
const autos = require('../lib/autos');

const TOGGLES = [
    { pattern: 'autostatusview', key: 'autoViewStatus', label: 'Auto status view', alias: ['autoviewstatus'] },
    { pattern: 'autostatusreact', key: 'autoStatusReact', label: 'Auto status react', alias: ['autolikestatus'] },
    { pattern: 'autochannelreact', key: 'autoChannelReact', label: 'Auto channel reactions', alias: [] },
    { pattern: 'autofollownewsletter', key: 'autoFollowNewsletter', label: 'Auto follow newsletter', alias: ['autofollow'] }
];

for (const t of TOGGLES) {
    cmd({
        pattern: t.pattern,
        name: t.pattern,
        alias: t.alias,
        category: 'Owner',
        desc: `${t.label} on/off`,
        owner: true,
        filename: __filename
    }, async (sock, m) => {
        const v = (m.args[0] || '').toLowerCase();
        if (v !== 'on' && v !== 'off') {
            return m.reply(`⚙️ *${t.label}* is *${config[t.key] ? 'ON' : 'OFF'}*\n\nUsage: ${m.prefix}${t.pattern} on | off`);
        }
        config[t.key] = v === 'on';
        await m.reply(`✅ ${t.label} turned *${v.toUpperCase()}* (resets to the env setting on restart).`);
        if (t.key === 'autoFollowNewsletter' && config[t.key]) autos.autoFollowNewsletter(sock);
    });
}
