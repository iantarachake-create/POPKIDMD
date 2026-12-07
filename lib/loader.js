'use strict';

const fs = require('fs');
const path = require('path');
const { log } = require('./logger');
const { listCommands } = require('./commands');

function walk(dir) {
  let files = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files = files.concat(walk(full));
    else if (entry.isFile() && entry.name.endsWith('.js') && !entry.name.startsWith('_')) files.push(full);
  }
  return files.sort();
}

/** Auto-load every .js file inside the plugins folder (recursively). */
function loadPlugins(dir) {
  if (!fs.existsSync(dir)) {
    log.warn(`Plugins folder not found: ${dir}`);
    return 0;
  }
  let loaded = 0;
  for (const file of walk(dir)) {
    try {
      require(file);
      loaded++;
    } catch (e) {
      log.error(`Plugin failed to load: ${path.relative(dir, file)} → ${e.message}`);
    }
  }
  const total = listCommands().length;
  log.ok(`Loaded ${loaded} plugin file(s) • ${total} command(s)`);
  return total;
}

module.exports = { loadPlugins };
