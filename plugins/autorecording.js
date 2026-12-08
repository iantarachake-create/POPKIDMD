'use strict';

const { cmd } = require('../arslan');
const config = require('../lib/config');
const presence = require('../lib/presence');

cmd({
    pattern: 'autorecording',
    name: 'autorecording',
    alias: ['autorecord'],
    category: 'Owner',
    desc: 'Show "recording audio…" when a message arrives — autorecording on | off',
    owner: true,
    filename: __filename
}, async (sock, m) => presence.toggleCommand(m, {
    pattern: 'autorecording',
    label: 'Auto recording',
    isOn: () => config.presenceMode === 'recording',
    set: (on) => {
        const prev = presence.setMode(on ? 'recording' : 'none');
        return on && prev !== 'none' && prev !== 'recording' ? `(replaced the previous mode: ${prev})` : '';
    },
    note: 'The bot will show "recording audio…" in chats.'
}));
