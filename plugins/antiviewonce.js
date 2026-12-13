'use strict';

const { cmd } = require('../arslan');
const config = require('../lib/config');
const antiviewonce = require('../lib/antiviewonce');

const ON = new Set(['on', 'enable', 'enabled', 'activate', 'true', '1', 'yes', 'start']);
const OFF = new Set(['off', 'disable', 'disabled', 'deactivate', 'false', '0', 'no', 'stop']);

const box = (lines) => `╭─❏ 「 ANTIVIEWONCE 」\n${lines.map((l) => `│ ${l}`).join('\n')}\n╰───────────────`;

cmd({
    pattern: 'antiviewonce',
    name: 'antiviewonce',
    alias: ['antivv', 'antiviewonse'],
    category: 'Owner',
    desc: 'Save view-once media as it arrives — antiviewonce on | off | clear',
    owner: true,
    filename: __filename
}, async (sock, m) => {
    const p = m.prefix;
    const value = (m.args[0] || '').toLowerCase();
    await m.react('⌛').catch(() => {});

    const usage = ['', '📌 Usage:', `${p}antiviewonce on | off | clear`, `Then reply to the view-once with ${p}vv`];

    try {
        if (ON.has(value) || OFF.has(value)) {
            const on = ON.has(value);
            if (!!config.antiViewOnce === on) {
                await m.react('❌').catch(() => {});
                return m.reply(box([`Antiviewonce is already ${on ? 'ON' : 'OFF'}.`, ...usage]));
            }
            antiviewonce.setEnabled(on);
            await m.react('✅').catch(() => {});
            return m.reply(box([
                `Antiviewonce ${on ? 'ON ✅' : 'OFF ❌'}`,
                on ? 'New view-once media will be saved when it arrives.' : 'Saved copies were cleared.',
                ...usage
            ]));
        }

        if (value === 'clear') {
            antiviewonce.clear();
            await m.react('✅').catch(() => {});
            return m.reply(box(['Saved view-once copies cleared.']));
        }

        await m.react('📋').catch(() => {});
        return m.reply(box([
            `Status: ${config.antiViewOnce ? 'ON ✅' : 'OFF ❌'}`,
            `Saved copies: ${antiviewonce.count()} (kept in memory until restart)`,
            ...usage
        ]));
    } catch (e) {
        await m.react('❌').catch(() => {});
        return m.reply(box([`Could not change antiviewonce: ${e.message}`]));
    }
});
