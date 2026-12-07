'use strict';

// Shared runtime state (used by the web server and plugins)
module.exports = {
  startedAt: Date.now(),
  status: 'starting', // starting | no_session | connecting | connected | reconnecting | logged_out | replaced
  connected: false,
  user: null,
};
