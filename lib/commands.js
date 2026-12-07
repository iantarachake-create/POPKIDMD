'use strict';

const commands = new Map(); // primary pattern -> command object
const aliases = new Map();  // alias -> primary pattern

/**
 * Register a command.
 *   cmd({ pattern, name, alias, category, desc, filename, owner, group, admin, botAdmin, private, hidden }, handler)
 *   handler = async (sock, m, ctx) => {}
 */
function cmd(info, handler) {
  if (!info || typeof info !== 'object') throw new TypeError('cmd(info, handler): info must be an object');
  if (typeof handler !== 'function') throw new TypeError('cmd(info, handler): handler must be a function');

  const pattern = String(info.pattern || info.name || '').toLowerCase().trim();
  if (!pattern) throw new TypeError('cmd(): "pattern" is required');

  const alias = [].concat(info.alias || [])
    .map((a) => String(a).toLowerCase().trim())
    .filter((a) => a && a !== pattern);

  const command = {
    ...info,
    pattern,
    name: info.name || pattern,
    alias,
    category: String(info.category || 'Other').trim() || 'Other',
    desc: info.desc || info.description || 'No description',
    handler,
  };

  commands.set(pattern, command);
  for (const a of alias) aliases.set(a, pattern);
  return command;
}

function findCommand(name) {
  const n = String(name || '').toLowerCase();
  return commands.get(n) || commands.get(aliases.get(n)) || null;
}

const listCommands = () => [...commands.values()];

function clearCommands() {
  commands.clear();
  aliases.clear();
}

module.exports = { cmd, commands, aliases, findCommand, listCommands, clearCommands };
