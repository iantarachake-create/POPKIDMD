'use strict';

const { cmd } = require('../arslan');
const config = require('../lib/config');
const presence = require('../lib/presence');

cmd({
    pattern: 'autotyping',
    name: 'autotyping',
    alias: ['autotype'],
    category: 'Owner',
    desc: 'Show "typing…" when a message arrives — autotyping on | off',
    owner: true,
    filename: __filename
}, async (sock, m) => presence.toggleCommand(m, {
    pattern: 'autotyping',
    label: 'Auto typing',
    isOn: () => config.presenceMode === 'typing',
    set: (on) => {
        const prev = presence.setMode(on ? 'typing' : 'none');
        return on && prev !== 'none' && prev !== 'typing' ? `(replaced the previous mode: ${prev})` : '';
    },
    note: 'The bot will show "typing…" in chats.'
}));
