'use strict';

/**
 * POPKID MD — self-update plugin
 *
 *   .update          check → download → install → report → restart
 *   .update check    only report whether an update exists
 *   .update force    re-install the latest version even if already up to date
 *
 * How it decides "is there an update": it compares the latest commit SHA of the GitHub branch
 * with the SHA saved in `.last_update_commit` after the previous update. (The old version-number
 * check never fired when package.json's version stayed the same — that was the bug.)
 *
 * Optional environment variables:
 *   UPDATE_REPO    "owner/name"  (default: iantarachake-create/POPKIDMD)
 *   UPDATE_BRANCH  branch name   (default: main)
 *   GITHUB_TOKEN   raises the API rate limit / allows a private repo
 *   UPDATE_PROTECT extra comma-separated paths that must never be overwritten or deleted
 */

const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFileSync, execSync } = require('child_process');

const { cmd } = require('../arslan');
const { log } = require('../lib/logger');

/* ------------------------------------------------------------------ */
/* settings                                                           */
/* ------------------------------------------------------------------ */

const REPO = process.env.UPDATE_REPO || 'iantarachake-create/POPKIDMD';
const BRANCH = process.env.UPDATE_BRANCH || 'main';
const TOKEN = process.env.GITHUB_TOKEN || process.env.UPDATE_TOKEN || '';

const PROJECT_ROOT = path.resolve(__dirname, '..');
const COMMIT_FILE = path.join(PROJECT_ROOT, '.last_update_commit');

// Never replaced or deleted by an update.
const PROTECTED_PATHS = [
  'config.js', '.env', '.env.local', 'session', 'sessions', 'auth_info',
  'database', 'db', 'data', 'store', 'storage', 'node_modules',
  'package-lock.json', '.last_update_commit', '.update', '.update-state.json',
  '.git', '.github', 'tmp', 'temp', 'logs', 'media',
  ...String(process.env.UPDATE_PROTECT || '').split(',').map((s) => s.trim().replace(/\/+$/, '')).filter(Boolean),
];

/* ------------------------------------------------------------------ */
/* messages (same style as the original POPKID MD update system)      */
/* ------------------------------------------------------------------ */

const MSG = {
  checking: '🔄 *POPKID MD UPDATE SYSTEM*\nChecking for the latest version...',
  found: (v) => `📦 *New update found!*\nVersion: ${v}\nPreparing to download and install...`,
  foundCheck: (v, p) => `📦 *New update found!*\nVersion: ${v}\n\nType *${p}update* to install it.`,
  upToDate: '✅ *POPKID MD is already up to date!*\nYou are running the latest version.',
  failed: (why) =>
    '❌ *Update failed.*\nYour current installation has been preserved. Please try again later.' +
    (why ? `\n\n_${String(why).slice(0, 200)}_` : ''),
  busy: '⏳ An update is already in progress. Please wait...',
  restarting: '♻️ Update installed. Restarting to finish...',
  success: (v, bullets) =>
    `✅ *POPKID MD UPDATED SUCCESSFULLY!*\n\nLatest Version: ${v}\n\n*What's New:*\n` +
    bullets.map((b) => `• ${b}`).join('\n') +
    '\n\nYour bot is now running the latest version!',
};

/* ------------------------------------------------------------------ */
/* helpers                                                            */
/* ------------------------------------------------------------------ */

const posix = (p) => p.split(path.sep).join('/');

function isProtected(rel) {
  const n = posix(rel);
  return PROTECTED_PATHS.some((item) => n === item || n.startsWith(`${item}/`));
}

function getLocalCommit() {
  try { return fs.readFileSync(COMMIT_FILE, 'utf8').trim() || null; } catch (_) { return null; }
}
const saveLocalCommit = (sha) => fs.writeFileSync(COMMIT_FILE, sha, 'utf8');

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (_) { return null; }
}

function ghHeaders(extra = {}) {
  const h = { 'User-Agent': 'POPKID-MD-Updater', Accept: 'application/vnd.github+json', ...extra };
  if (TOKEN) h.Authorization = `Bearer ${TOKEN}`;
  return h;
}

/* ------------------------------------------------------------------ */
/* GitHub                                                             */
/* ------------------------------------------------------------------ */

// No token: read the branch head from GitHub's git endpoint, which is outside the REST API's 60/hour limit.
async function getPublicCommit() {
  const get = (url) => fetch(url, { headers: { 'User-Agent': 'POPKID-MD-Updater' }, signal: AbortSignal.timeout(30000) });

  const res = await get(`https://github.com/${REPO}.git/info/refs?service=git-upload-pack`);
  if (!res.ok) throw new Error(`GitHub returned HTTP ${res.status}`);
  const escaped = BRANCH.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const found = (await res.text()).match(new RegExp(`([0-9a-f]{40}) refs/heads/${escaped}\\n`));
  if (!found) throw new Error(`Branch "${BRANCH}" not found`);
  const sha = found[1];

  // commit title is only for the "What's New" line, so a failure here is fine
  let message = 'Improvements and bug fixes.';
  try {
    const feed = await get(`https://github.com/${REPO}/commits/${sha}.atom`);
    const title = feed.ok && (await feed.text()).match(/<entry>[\s\S]*?<title>\s*([\s\S]*?)\s*<\/title>/);
    if (title) {
      message = title[1].replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
    }
  } catch (_) { /* keep default */ }

  return { sha, message, date: null };
}

async function getLatestCommit() {
  if (!TOKEN) return getPublicCommit();
  const res = await fetch(`https://api.github.com/repos/${REPO}/commits/${encodeURIComponent(BRANCH)}`, {
    headers: ghHeaders(),
    signal: AbortSignal.timeout(30000),
  });
  if (!res.ok) throw new Error(`GitHub returned HTTP ${res.status}`);
  const data = await res.json();
  if (!data || !data.sha) throw new Error('GitHub returned no commit information');
  return {
    sha: data.sha,
    message: String((data.commit && data.commit.message) || 'Improvements and bug fixes.').split('\n')[0],
    date: (data.commit && ((data.commit.committer && data.commit.committer.date) || (data.commit.author && data.commit.author.date))) || null,
  };
}

async function downloadUpdate(zipPath, sha) {
  // pin the download to the exact commit we just checked
  const url = TOKEN
    ? `https://api.github.com/repos/${REPO}/zipball/${sha}`
    : `https://codeload.github.com/${REPO}/zip/${sha}`;
  const res = await fetch(url, {
    headers: ghHeaders(),
    redirect: 'follow',
    signal: AbortSignal.timeout(180000),
  });
  if (!res.ok) throw new Error(`Failed to download update: HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length < 100 || buf.readUInt32LE(0) !== 0x04034b50) throw new Error('GitHub did not return a valid zip archive.');
  fs.writeFileSync(zipPath, buf);
}

/* ------------------------------------------------------------------ */
/* extract / validate                                                 */
/* ------------------------------------------------------------------ */

function extractUpdate(zipPath, destination) {
  let AdmZip;
  try {
    AdmZip = require('adm-zip');
  } catch (_) {
    throw new Error('Missing dependency "adm-zip". Run: npm install adm-zip');
  }
  new AdmZip(zipPath).extractAllTo(destination, true);

  const dirs = fs.readdirSync(destination, { withFileTypes: true }).filter((e) => e.isDirectory());
  if (dirs.length !== 1) throw new Error('Invalid GitHub update archive structure.');
  return path.join(destination, dirs[0].name);
}

function listJsFiles(dir, base = dir) {
  let out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name === 'node_modules' || e.name === '.git') continue;
      out = out.concat(listJsFiles(full, base));
    } else if (/\.(js|cjs)$/.test(e.name)) out.push(full);
  }
  return out;
}

function validateUpdate(root) {
  for (const f of ['index.js', 'package.json']) {
    if (!fs.existsSync(path.join(root, f))) throw new Error(`Update validation failed: "${f}" is missing.`);
  }
  if (!readJson(path.join(root, 'package.json'))) throw new Error('Update contains an invalid package.json.');

  // a broken push must never brick the bot: syntax-check every script before touching anything
  for (const file of listJsFiles(root)) {
    try {
      execFileSync(process.execPath, ['--check', file], { stdio: 'pipe', timeout: 20000 });
    } catch (e) {
      const where = posix(path.relative(root, file));
      throw new Error(`Syntax error in ${where} — update cancelled.`);
    }
  }
}

/* ------------------------------------------------------------------ */
/* safe file sync (protected paths untouched, upstream deletions kept) */
/* ------------------------------------------------------------------ */

function syncDirectory(source, destination, relative = '') {
  fs.mkdirSync(destination, { recursive: true });
  const src = fs.readdirSync(source, { withFileTypes: true });
  const dst = fs.readdirSync(destination, { withFileTypes: true });

  // remove files deleted upstream
  for (const entry of dst) {
    const rel = path.join(relative, entry.name);
    if (isProtected(rel)) continue;
    if (!src.some((s) => s.name === entry.name)) {
      fs.rmSync(path.join(destination, entry.name), { recursive: true, force: true });
    }
  }

  // copy new / changed files
  for (const entry of src) {
    const rel = path.join(relative, entry.name);
    if (isProtected(rel)) continue;
    const from = path.join(source, entry.name);
    const to = path.join(destination, entry.name);
    if (entry.isDirectory()) syncDirectory(from, to, rel);
    else {
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.copyFileSync(from, to);
    }
  }
}

/* ------------------------------------------------------------------ */
/* restart                                                            */
/* ------------------------------------------------------------------ */

// Panels, Docker, Heroku, Render, Railway and PM2 all restart the process when it exits.
function restartBot() {
  log.info('[UPDATE] Exiting so the host restarts the updated bot…');
  setTimeout(() => process.exit(0), 1500);
}

/* ------------------------------------------------------------------ */
/* lock                                                               */
/* ------------------------------------------------------------------ */

const isLocked = () => global.__popkidUpdateInProgress === true;
const setLock = (v) => { global.__popkidUpdateInProgress = v; };

/* ------------------------------------------------------------------ */
/* command                                                            */
/* ------------------------------------------------------------------ */

cmd({
  pattern: 'update',
  name: 'update',
  alias: ['upgrade', 'selfupdate', 'patch'],
  category: 'Owner',
  desc: 'Update the bot to the latest version',
  owner: true,
  filename: __filename,
}, async (sock, m) => {
  const sub = (m.args[0] || '').toLowerCase();

  if (isLocked()) return m.reply(MSG.busy);
  setLock(true);

  let restarting = false;
  let tempDir = null;

  try {
    await m.reply(MSG.checking);

    const latest = await getLatestCommit();
    const localCommit = getLocalCommit();
    const short = latest.sha.slice(0, 7);

    const upToDate = localCommit && localCommit === latest.sha;
    if (upToDate && sub !== 'force') return await m.reply(MSG.upToDate);
    if (sub === 'check') return await m.reply(MSG.foundCheck(short, m.prefix));

    await m.reply(MSG.found(short));

    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'popkid-update-'));
    const zipPath = path.join(tempDir, 'update.zip');
    const extractPath = path.join(tempDir, 'extracted');
    fs.mkdirSync(extractPath, { recursive: true });

    // 1. download → extract → validate (nothing local is touched yet)
    await downloadUpdate(zipPath, latest.sha);
    const sourceRoot = extractUpdate(zipPath, extractPath);
    validateUpdate(sourceRoot);

    const oldPkg = readJson(path.join(PROJECT_ROOT, 'package.json')) || {};
    const newPkg = readJson(path.join(sourceRoot, 'package.json')) || {};
    const dep = (p) => JSON.stringify([p.dependencies, p.optionalDependencies, p.overrides]);
    const depsChanged = dep(oldPkg) !== dep(newPkg);

    // 2. install files
    syncDirectory(sourceRoot, PROJECT_ROOT);

    // 3. dependencies, only when package.json changed
    if (depsChanged) {
      log.info('[UPDATE] Dependencies changed — running npm install…');
      try {
        execSync('npm install --omit=dev --no-audit --no-fund --loglevel=error', {
          cwd: PROJECT_ROOT, stdio: 'pipe', timeout: 5 * 60 * 1000,
        });
      } catch (e) {
        throw new Error(`Dependency installation failed: ${String(e.message).split('\n')[0]}`);
      }
    }

    // 4. remember what we installed
    saveLocalCommit(latest.sha);

    const version = `${newPkg.version || oldPkg.version || '1.0.0'} (${short})`;
    await m.reply(MSG.success(version, [latest.message]));
    await m.reply(MSG.restarting);

    restarting = true;
    setLock(false);
    restartBot();
  } catch (e) {
    log.error('[UPDATE] failed:', e && e.message ? e.message : e);
    await m.reply(MSG.failed(e && e.message)).catch(() => {});
  } finally {
    if (tempDir) { try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch (_) { /* ignore */ } }
    if (!restarting) setLock(false);
  }
});

module.exports = { _internals: { isProtected, syncDirectory, validateUpdate } };
