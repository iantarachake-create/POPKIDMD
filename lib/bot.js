'use strict';

const config = require('./config');
const state = require('./state');
const { log, baileysLogger } = require('./logger');
const { loadBaileys } = require('./baileys');
const { clearSession } = require('./session');
const { listCommands } = require('./commands');
const handler = require('./handler');
const autos = require('./autos');
const { sleep, jidNum } = require('./utils');

let sock = null;
let announced = false;
let reconnecting = false;
let attempts = 0;

/** Connection message sent to the owner (design kept exactly). */
function connectedText() {
  return (
    `*POPKID BOT IS CONNECTED* ✅\n\n` +
    `❒ \n` +
    `╔═══━───━━━─═══╗\n` +
    `        ✅SESSION ID\n` +
    `╚═══━───━━━─═══╝\n` +
    `╔═══━───━━━─═══╗\n` +
    ` 🟢Verified  \n` +
    ` 🔐Secure \n` +
    ` 🧑‍💻Base64\n` +
    `╚═══━───━━━─═══╝\n\n` +
    `🔰 Prefix : ${config.prefixes[0] || 'none'}\n` +
    `🌐 Mode : ${config.mode}\n` +
    `📦 Commands : ${listCommands().length}\n\n` +
    `Type *${config.prefixes[0] || ''}menu* to see all commands.`
  );
}

async function sendConnectedMessage(s) {
  await sleep(3000);
  const target = config.owners[0] ? `${config.owners[0]}@s.whatsapp.net` : `${jidNum(s.user.id)}@s.whatsapp.net`;
  await s.sendMessage(target, { text: connectedText() });
  log.ok(`Connection message sent to ${jidNum(target)}`);
}

async function startBot() {
  const B = await loadBaileys();
  const makeWASocket = typeof B.default === 'function' ? B.default : B.makeWASocket;
  const { useMultiFileAuthState, makeCacheableSignalKeyStore, fetchLatestBaileysVersion, DisconnectReason } = B;

  state.status = attempts ? 'reconnecting' : 'connecting';
  const { state: auth, saveCreds } = await useMultiFileAuthState(config.sessionDir);

  let version;
  try {
    ({ version } = await fetchLatestBaileysVersion());
  } catch (_) { /* use Baileys default */ }

  sock = makeWASocket({
    ...(version ? { version } : {}),
    logger: baileysLogger,
    auth: {
      creds: auth.creds,
      keys: makeCacheableSignalKeyStore(auth.keys, baileysLogger),
    },
    browser: ['Mac OS', 'Chrome', '14.4.1'],
    printQRInTerminal: false,
    markOnlineOnConnect: config.alwaysOnline,
    syncFullHistory: false,
    generateHighQualityLinkPreview: true,
    getMessage: handler.getMessage,
    cachedGroupMetadata: handler.cachedGroupMetadata,
  });

  const current = sock;
  autos.attachStatusListener(current); // raw CB:status node → status view / react

  current.ev.on('creds.update', saveCreds);

  current.ev.on('connection.update', async (update) => {
    if (current !== sock) return;
    const { connection, lastDisconnect } = update;

    if (connection === 'open') {
      attempts = 0;
      reconnecting = false;
      state.connected = true;
      state.status = 'connected';
      state.user = jidNum(current.user && current.user.id);
      log.ok(`${config.botName} connected as ${state.user}`);
      if (!announced) {
        announced = true;
        sendConnectedMessage(current).catch((e) => log.warn('Could not send connection message:', e.message));
      }
      setTimeout(() => { if (current === sock) autos.autoFollowNewsletter(current); }, 1500);
    }

    if (connection === 'close') {
      state.connected = false;
      const code = lastDisconnect && lastDisconnect.error && lastDisconnect.error.output
        ? lastDisconnect.error.output.statusCode
        : undefined;
      const reason = (lastDisconnect && lastDisconnect.error && lastDisconnect.error.message) || 'unknown';
      log.warn(`Connection closed (code ${code}, ${reason})`);

      const LOGGED_OUT = (DisconnectReason && DisconnectReason.loggedOut) || 401;
      const REPLACED = (DisconnectReason && DisconnectReason.connectionReplaced) || 440;

      if (code === LOGGED_OUT) {
        state.status = 'logged_out';
        log.error('Session logged out. Generate a new SESSION_ID, update it and restart.');
        clearSession();
        return;
      }
      if (code === REPLACED) {
        state.status = 'replaced';
        log.error('Session opened on another device/instance. Stop the other instance and restart.');
        return;
      }

      if (reconnecting) return;
      reconnecting = true;
      state.status = 'reconnecting';
      const delay = code === 515 ? 1000 : Math.min(30000, 2000 * 2 ** Math.min(attempts, 4));
      attempts++;
      log.info(`Reconnecting in ${Math.round(delay / 1000)}s…`);
      setTimeout(() => {
        reconnecting = false;
        startBot().catch((e) => {
          log.error('Reconnect failed:', e.message);
          reconnecting = false;
          setTimeout(() => startBot().catch(() => {}), 10000);
        });
      }, delay);
    }
  });

  current.ev.on('messages.upsert', (data) => handler.handleMessages(current, data));
  current.ev.on('messages.update', (updates) => autos.onUpdate(current, updates));
  current.ev.on('groups.update', (updates) => updates.forEach((u) => u.id && handler.invalidateGroup(u.id)));
  current.ev.on('group-participants.update', (u) => u && u.id && handler.invalidateGroup(u.id));

  return current;
}

const getSock = () => sock;

module.exports = { startBot, getSock };
