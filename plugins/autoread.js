'use strict';

const { cmd } = require('../arslan');
const config = require('../lib/config');
const presence = require('../lib/presence');

cmd({
    pattern: 'autoread',
    name: 'autoread',
    alias: ['autoreadmessages', 'readall'],
    category: 'Owner',
    desc: 'Automatically mark incoming messages as read — autoread on | off',
    owner: true,
    filename: __filename
}, async (sock, m) => presence.toggleCommand(m, {
    pattern: 'autoread',
    label: 'Auto read',
    isOn: () => !!config.autoRead,
    set: (on) => { presence.setAutoRead(on); },
    note: 'Incoming messages will be marked as read (blue ticks).'
}));
