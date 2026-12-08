'use strict';

const { cmd } = require('../arslan');
const config = require('../lib/config');
const presence = require('../lib/presence');

cmd({
    pattern: 'autorecordtyping',
    name: 'autorecordtyping',
    alias: ['autotyperecord', 'autorecordtype'],
    category: 'Owner',
    desc: 'Alternate "typing…" and "recording…" when a message arrives — autorecordtyping on | off',
    owner: true,
    filename: __filename
}, async (sock, m) => presence.toggleCommand(m, {
    pattern: 'autorecordtyping',
    label: 'Auto record + typing',
    isOn: () => config.presenceMode === 'both',
    set: (on) => {
        const prev = presence.setMode(on ? 'both' : 'none');
        return on && prev !== 'none' && prev !== 'both' ? `(replaced the previous mode: ${prev})` : '';
    },
    note: 'The bot will alternate between "typing…" and "recording audio…".'
}));
