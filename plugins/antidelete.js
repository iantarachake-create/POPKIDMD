'use strict';

const { cmd } = require('../arslan');
const config = require('../lib/config');
const antidelete = require('../lib/antidelete');

const ON = new Set(['on', 'enable', 'enabled', 'activate', 'true', '1', 'yes', 'start']);
const OFF = new Set(['off', 'disable', 'disabled', 'deactivate', 'false', '0', 'no', 'stop']);

const box = (lines) => `╭─❏ 「 ANTIDELETE 」\n${lines.map((l) => `│ ${l}`).join('\n')}\n╰───────────────`;

cmd({
    pattern: 'antidelete',
    name: 'antidelete',
    alias: ['antidel', 'antidlt'],
    category: 'Owner',
    desc: 'Recover deleted messages — antidelete on | off | owner | chat',
    owner: true,
    filename: __filename
}, async (sock, m) => {
    const p = m.prefix;
    const value = (m.args[0] || '').toLowerCase();
    await m.react('⌛').catch(() => {});

    const usage = [
        '',
        '📌 Usage:',
        `${p}antidelete on | off`,
        `${p}antidelete owner  (send to my inbox)`,
        `${p}antidelete chat   (send in the same chat)`
    ];
    const where = () => (config.antiDeleteDest === 'chat' ? 'the same chat' : 'owner inbox');

    try {
        if (ON.has(value) || OFF.has(value)) {
            const on = ON.has(value);
            if (!!config.antiDelete === on) {
                await m.react('❌').catch(() => {});
                return m.reply(box([`Antidelete is already ${on ? 'ON' : 'OFF'}.`, ...usage]));
            }
            antidelete.setEnabled(on);
            await m.react('✅').catch(() => {});
            return m.reply(box([
                `Antidelete ${on ? 'ON ✅' : 'OFF ❌'}`,
                on ? `Deleted messages will be sent to ${where()}.` : 'Deleted messages will no longer be recovered.',
                ...usage
            ]));
        }

        if (value === 'owner' || value === 'chat') {
            antidelete.setDest(value);
            await m.react('✅').catch(() => {});
            return m.reply(box([`Recovered messages now go to ${where()}.`, `Status: ${config.antiDelete ? 'ON ✅' : 'OFF ❌'}`]));
        }

        await m.react('📋').catch(() => {});
        return m.reply(box([
            `Status: ${config.antiDelete ? 'ON ✅' : 'OFF ❌'}`,
            `Send to: ${where()}`,
            ...usage
        ]));
    } catch (e) {
        await m.react('❌').catch(() => {});
        return m.reply(box([`Could not change antidelete: ${e.message}`]));
    }
});
