'use strict';

/**
 * POPKID MD — self-update plugin
 *
 *   .update          check → download → backup → apply → (hot-reload | restart) → report
 *   .update check    only report whether an update exists
 *   .update force    re-apply the latest version even if already up to date
 *
 * Latest version is read from GitHub: latest release → highest version tag → package.json on the
 * default branch (whichever is highest). The repository is never shown to WhatsApp users.
 *
 * Optional environment variables:
 *   UPDATE_REPO     "owner/name"   (default: the POPKID MD main repo)
 *   UPDATE_BRANCH   branch used for the package.json manifest (default: repo default branch)
 *   GITHUB_TOKEN    raises the API rate limit / allows a private repo
 *   UPDATE_PROTECT  extra comma-separated paths (or folder/ prefixes) that must never be overwritten
 */

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { execFile, spawn } = require('child_process');
const { cmd, clearCommands } = require('../arslan');
const config = require('../lib/config');
const state = require('../lib/state');
const { log } = require('../lib/logger');
const { loadPlugins } = require('../lib/loader');

/* ------------------------------------------------------------------ */
/* settings                                                           */
/* ------------------------------------------------------------------ */

const ROOT = path.resolve(__dirname, '..');
const REPO = process.env.UPDATE_REPO || 'iantarachake-create/POPKIDMD';
const BRANCH = process.env.UPDATE_BRANCH || '';
const TOKEN = process.env.GITHUB_TOKEN || process.env.UPDATE_TOKEN || '';
const API = 'https://api.github.com';

const WORK = path.join(ROOT, '.update');
const STATE_FILE = path.join(ROOT, '.update-state.json');
const LOCK_FILE = path.join(WORK, 'lock');
const PENDING_FILE = path.join(WORK, 'pending.json');
const LOCK_STALE_MS = 15 * 60 * 1000;
const MAX_ZIP = 150 * 1024 * 1024;

/* ------------------------------------------------------------------ */
/* messages                                                           */
/* ------------------------------------------------------------------ */

const MSG = {
  checking: '🔄 *POPKID MD UPDATE SYSTEM*\nChecking for the latest version...',
  found: (v) => `📦 *New update found!*\nVersion: ${v}\nPreparing to download and install...`,
  foundCheck: (v, p) => `📦 *New update found!*\nVersion: ${v}\n\nType *${p}update* to install it.`,
  upToDate: '✅ *POPKID MD is already up to date!*\nYou are running the latest version.',
  failed: '❌ *Update failed.*\nYour current installation has been preserved. Please try again later.',
  busy: '⏳ An update is already in progress. Please wait...',
  restarting: '♻️ Update installed. Restarting to finish...',
  success: (v, bullets) =>
    `✅ *POPKID MD UPDATED SUCCESSFULLY!*\n\nLatest Version: ${v}\n\n*What's New:*\n` +
    bullets.map((b) => `• ${b}`).join('\n') +
    `\n\nYour bot is now running the latest version!`,
  notKept:
    '⚠️ The update was installed, but this host reset its files when the bot restarted, so the old version is running again. ' +
    'Hosts without a persistent disk can only keep updates by deploying the new version.',
};

/* ------------------------------------------------------------------ */
/* small helpers                                                      */
/* ------------------------------------------------------------------ */

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const posix = (p) => p.split(path.sep).join('/');

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (_) { return null; }
}
function rmrf(p) { try { fs.rmSync(p, { recursive: true, force: true }); } catch (_) { /* ignore */ } }

function listFiles(dir, base = dir) {
  let out = [];
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) out = out.concat(listFiles(full, base));
    else if (e.isFile()) out.push(posix(path.relative(base, full)));
  }
  return out;
}

function run(file, args, opts = {}) {
  return new Promise((resolve, reject) => {
    execFile(file, args, { maxBuffer: 20 * 1024 * 1024, ...opts }, (err, stdout, stderr) => {
      if (err) { err.stderr = stderr; return reject(err); }
      resolve({ stdout, stderr });
    });
  });
}

/* ---- versions ---- */
const cleanVersion = (v) => String(v || '').trim().replace(/^v/i, '');
function parseVer(v) {
  const m = cleanVersion(v).match(/^(\d+)(?:\.(\d+))?(?:\.(\d+))?/);
  return m ? [Number(m[1]), Number(m[2] || 0), Number(m[3] || 0)] : null;
}
function cmpVer(a, b) {
  const pa = parseVer(a), pb = parseVer(b);
  if (!pa || !pb) return cleanVersion(a) === cleanVersion(b) ? 0 : 1;
  for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return pa[i] > pb[i] ? 1 : -1;
  return 0;
}
function localVersion() {
  const pkg = readJson(path.join(ROOT, 'package.json'));
  return cleanVersion(pkg && pkg.version) || '0.0.0';
}

/* ------------------------------------------------------------------ */
/* protected files (never overwritten or deleted)                     */
/* ------------------------------------------------------------------ */

function protection() {
  const prefixes = ['node_modules/', '.git/', '.github/', '.update/', 'session/', 'database/', 'data/', 'db/', 'storage/', 'store/'];
  const exact = new Set(['.env', '.env.local', '.env.production', '.env.development', 'config.js', 'config.json', '.update-state.json']);

  const sess = posix(path.relative(ROOT, path.resolve(config.sessionDir)));
  if (sess && !sess.startsWith('..') && !path.isAbsolute(sess)) prefixes.push(sess.replace(/\/?$/, '/'));

  for (const extra of String(process.env.UPDATE_PROTECT || '').split(',').map((s) => s.trim()).filter(Boolean)) {
    if (extra.endsWith('/')) prefixes.push(extra); else exact.add(extra);
  }
  return (rel) =>
    exact.has(rel) ||
    prefixes.some((p) => rel.startsWith(p)) ||
    /\.(db|sqlite|sqlite3|db-journal|db-wal|db-shm)$/i.test(rel);
}

/* ------------------------------------------------------------------ */
/* GitHub access                                                      */
/* ------------------------------------------------------------------ */

function ghHeaders() {
  const h = { 'User-Agent': 'POPKID-MD-Updater', Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' };
  if (TOKEN) h.Authorization = `Bearer ${TOKEN}`;
  return h;
}

async function ghJson(p, { allow404 = false } = {}) {
  const res = await fetch(`${API}${p}`, { headers: ghHeaders(), signal: AbortSignal.timeout(30000) });
  if (res.status === 404 && allow404) return null;
  if (!res.ok) throw new Error(`GitHub API ${res.status} (${p.split('?')[0]})`);
  return res.json();
}

/** Finds the newest published version. */
async function getRemote() {
  const candidates = [];

  const rel = await ghJson(`/repos/${REPO}/releases/latest`, { allow404: true }).catch(() => null);
  if (rel && rel.tag_name && parseVer(rel.tag_name)) {
    candidates.push({ mode: 'release', rank: 3, version: cleanVersion(rel.tag_name), ref: rel.tag_name, notes: rel.body || '' });
  } else {
    const tags = await ghJson(`/repos/${REPO}/tags?per_page=50`, { allow404: true }).catch(() => null);
    if (Array.isArray(tags)) {
      const valid = tags.filter((t) => parseVer(t.name)).sort((a, b) => cmpVer(b.name, a.name));
      if (valid.length) {
        candidates.push({ mode: 'tag', rank: 2, version: cleanVersion(valid[0].name), ref: valid[0].name, sha: valid[0].commit && valid[0].commit.sha, notes: '' });
      }
    }
  }

  // version manifest: package.json on the branch
  try {
    const info = await ghJson(`/repos/${REPO}`);
    const branch = BRANCH || info.default_branch || 'main';
    const commit = await ghJson(`/repos/${REPO}/commits/${encodeURIComponent(branch)}`);
    const file = await ghJson(`/repos/${REPO}/contents/package.json?ref=${commit.sha}`);
    const pkg = JSON.parse(Buffer.from(file.content, 'base64').toString('utf8'));
    if (pkg.version) candidates.push({ mode: 'manifest', rank: 1, version: cleanVersion(pkg.version), ref: commit.sha, sha: commit.sha, branch, notes: '' });
  } catch (e) {
    if (!candidates.length) throw e;
  }

  if (!candidates.length) throw new Error('no version information found');
  candidates.sort((a, b) => cmpVer(b.version, a.version) || b.rank - a.rank);
  return candidates[0];
}

function updateAvailable(local, remote, st) {
  const c = cmpVer(remote.version, local);
  if (c > 0) return true;
  // branch-only workflow: same version number but new commits since our last update
  return c === 0 && remote.mode === 'manifest' && !!st.sha && st.sha !== remote.sha;
}

async function downloadZip(ref) {
  const res = await fetch(`${API}/repos/${REPO}/zipball/${encodeURI(ref)}`, {
    headers: ghHeaders(), redirect: 'follow', signal: AbortSignal.timeout(180000),
  });
  if (!res.ok) throw new Error(`download failed (${res.status})`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > MAX_ZIP) throw new Error('archive too large');
  if (buf.length < 100 || buf.readUInt32LE(0) !== 0x04034b50) throw new Error('download is not a zip archive');
  return buf;
}

/* ------------------------------------------------------------------ */
/* zip reader (no dependencies)                                       */
/* ------------------------------------------------------------------ */

function unzip(buf) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('invalid zip (no directory)');
  const total = buf.readUInt16LE(eocd + 10);
  const cdOff = buf.readUInt32LE(eocd + 16);
  if (total === 0xffff || cdOff === 0xffffffff) throw new Error('zip64 archives are not supported');

  const out = [];
  let p = cdOff;
  for (let n = 0; n < total; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('invalid zip directory');
    const method = buf.readUInt16LE(p + 10);
    const csize = buf.readUInt32LE(p + 20);
    const usize = buf.readUInt32LE(p + 24);
    const nlen = buf.readUInt16LE(p + 28);
    const elen = buf.readUInt16LE(p + 30);
    const clen = buf.readUInt16LE(p + 32);
    const loff = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nlen);
    p += 46 + nlen + elen + clen;

    if (name.endsWith('/')) continue;
    const parts = name.split('/');
    parts.shift(); // GitHub wraps everything in one top-level folder
    const rel = parts.join('/');
    if (!rel) continue;
    if (rel.includes('\\') || path.isAbsolute(rel) || rel.split('/').some((s) => s === '..' || s === '')) throw new Error('unsafe path in archive');

    if (buf.readUInt32LE(loff) !== 0x04034b50) throw new Error('invalid zip entry');
    const start = loff + 30 + buf.readUInt16LE(loff + 26) + buf.readUInt16LE(loff + 28);
    const raw = buf.subarray(start, start + csize);
    let data;
    if (method === 0) data = raw;
    else if (method === 8) data = zlib.inflateRawSync(raw);
    else throw new Error('unsupported zip compression');
    if (data.length !== usize) throw new Error('corrupt zip entry');
    out.push({ rel, data });
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* changelog                                                          */
/* ------------------------------------------------------------------ */

function cleanLines(text) {
  return String(text || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !/^#{1,6}\s/.test(l) && !/^\**full changelog/i.test(l) && !/^[-=_*]{3,}$/.test(l))
    .map((l) => l
      .replace(/^[-*•+]\s+/, '')
      .replace(/^\d+\.\s+/, '')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .replace(/https?:\/\/\S+/g, '')          // never leak links (repo URL etc.)
      .replace(/\b[\w.-]*github\.com\S*/gi, '')
      .replace(/\s+by\s+@\S+(\s+in)?\s*$/i, '')   // "by @user in <pr link>" noise
      .replace(/\*\*|__|`/g, '')
      .replace(/\s+/g, ' ')
      .trim())
    .filter((l) => l.length > 2)
    .map((l) => (l.length > 140 ? `${l.slice(0, 137)}…` : l));
}

function changelogFromFile(stageDir, version) {
  const file = ['CHANGELOG.md', 'changelog.md', 'CHANGES.md'].map((f) => path.join(stageDir, f)).find((f) => fs.existsSync(f));
  if (!file) return [];
  const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
  const v = cleanVersion(version).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const head = new RegExp(`^#{1,3}\\s*\\[?v?${v}\\]?(\\s|$|[-–—(])`, 'i');
  const start = lines.findIndex((l) => head.test(l));
  if (start < 0) return [];
  const body = [];
  for (let i = start + 1; i < lines.length; i++) {
    if (/^#{1,3}\s/.test(lines[i]) && !/^#{4,}/.test(lines[i])) break;
    body.push(lines[i]);
  }
  return cleanLines(body.join('\n'));
}

async function changelogFromCommits(remote, st) {
  let commits = [];
  if (st.sha) {
    const cmp = await ghJson(`/repos/${REPO}/compare/${st.sha}...${encodeURIComponent(remote.ref)}`, { allow404: true });
    commits = (cmp && cmp.commits) || [];
  } else if (remote.mode === 'manifest') {
    commits = (await ghJson(`/repos/${REPO}/commits?sha=${encodeURIComponent(remote.ref)}&per_page=6`)) || [];
  }
  const msgs = commits
    .map((c) => String((c.commit && c.commit.message) || '').split('\n')[0])
    .filter((s) => s && !/^merge\b/i.test(s));
  return cleanLines(msgs.reverse().join('\n'));
}

async function buildChangelog(remote, stageDir, st) {
  let lines = cleanLines(remote.notes);
  if (!lines.length) lines = changelogFromFile(stageDir, remote.version);
  if (!lines.length) lines = await changelogFromCommits(remote, st).catch(() => []);
  if (!lines.length) lines = ['Improvements and bug fixes.'];
  return lines.slice(0, 12);
}

/* ------------------------------------------------------------------ */
/* lock                                                               */
/* ------------------------------------------------------------------ */

let busy = false;

function acquireLock() {
  fs.mkdirSync(WORK, { recursive: true });
  try {
    fs.writeFileSync(LOCK_FILE, `${process.pid}:${Date.now()}`, { flag: 'wx' });
    return true;
  } catch (e) {
    if (e.code !== 'EEXIST') throw e;
    try {
      if (Date.now() - fs.statSync(LOCK_FILE).mtimeMs > LOCK_STALE_MS) {
        fs.writeFileSync(LOCK_FILE, `${process.pid}:${Date.now()}`);
        return true;
      }
    } catch (_) { /* fall through */ }
    return false;
  }
}
const releaseLock = () => rmrf(LOCK_FILE);

/* ------------------------------------------------------------------ */
/* apply (backup → write → verify → rollback on failure)             */
/* ------------------------------------------------------------------ */

function rollback(backupDir, created) {
  for (const rel of created) rmrf(path.join(ROOT, rel));
  const filesDir = path.join(backupDir, 'files');
  for (const rel of listFiles(filesDir)) {
    const dst = path.join(ROOT, rel);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(path.join(filesDir, rel), dst);
  }
}

function pruneBackups(keep = 3) {
  const dir = path.join(WORK, 'backup');
  if (!fs.existsSync(dir)) return;
  const all = fs.readdirSync(dir).sort();
  for (const d of all.slice(0, Math.max(0, all.length - keep))) rmrf(path.join(dir, d));
}

const depsOf = (pkg) => JSON.stringify([pkg && pkg.dependencies, pkg && pkg.optionalDependencies, pkg && pkg.overrides]);

function npmInstall() {
  const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  return run(npm, ['install', '--omit=dev', '--no-audit', '--no-fund', '--loglevel=error'], {
    cwd: ROOT, timeout: 10 * 60 * 1000, shell: process.platform === 'win32',
  });
}

async function applyUpdate(remote, st) {
  fs.mkdirSync(WORK, { recursive: true });
  const isProtected = protection();
  const stamp = String(Date.now());
  const tmp = path.join(WORK, 'tmp');
  const stage = path.join(tmp, 'stage');
  rmrf(tmp);
  fs.mkdirSync(stage, { recursive: true });

  // 1. download + extract into a staging folder
  log.info(`Update: downloading ${remote.version}…`);
  const entries = unzip(await downloadZip(remote.ref)).filter(
    (e) => !e.rel.startsWith('.git/') && !e.rel.startsWith('.github/')
  );
  const stagedAll = new Map(entries.map((e) => [e.rel, e.data]));
  if (!stagedAll.has('index.js') || !stagedAll.has('package.json')) throw new Error('archive does not look like the bot (index.js / package.json missing)');
  for (const [rel, data] of stagedAll) {
    const dst = path.join(stage, rel);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.writeFileSync(dst, data);
  }

  const newPkg = JSON.parse(stagedAll.get('package.json').toString('utf8'));
  const newVersion = cleanVersion(newPkg.version) || remote.version;
  const oldPkg = readJson(path.join(ROOT, 'package.json')) || {};
  const depsChanged = depsOf(oldPkg) !== depsOf(newPkg);

  // 2. plan: what changes, what was removed upstream
  const applicable = [...stagedAll.keys()].filter((rel) => !isProtected(rel));
  const changed = [];
  for (const rel of applicable) {
    const dst = path.join(ROOT, rel);
    const existed = fs.existsSync(dst);
    if (existed && Buffer.compare(fs.readFileSync(dst), stagedAll.get(rel)) === 0) continue;
    changed.push({ rel, existed });
  }
  const newSet = new Set(applicable);
  const removed = (Array.isArray(st.files) ? st.files : []).filter(
    (rel) => !newSet.has(rel) && !isProtected(rel) && fs.existsSync(path.join(ROOT, rel))
  );

  // 3. syntax-check every changed script so a broken push can never brick the bot
  for (const { rel } of changed.slice(0, 400)) {
    if (!/\.(js|cjs|mjs)$/.test(rel)) continue;
    try {
      await run(process.execPath, ['--check', path.join(stage, rel)], { timeout: 20000 });
    } catch (e) {
      throw new Error(`syntax error in ${rel}: ${String(e.stderr || e.message).split('\n')[0]}`);
    }
  }

  const bullets = await buildChangelog(remote, stage, st);

  // 4. backup everything that will be overwritten or deleted
  const backupDir = path.join(WORK, 'backup', stamp);
  const filesDir = path.join(backupDir, 'files');
  fs.mkdirSync(filesDir, { recursive: true });
  for (const rel of [...changed.filter((c) => c.existed).map((c) => c.rel), ...removed]) {
    const dst = path.join(filesDir, rel);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(path.join(ROOT, rel), dst);
  }
  const created = changed.filter((c) => !c.existed).map((c) => c.rel);

  // 5. apply (rollback on any failure)
  try {
    for (const { rel } of changed) {
      const dst = path.join(ROOT, rel);
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      fs.writeFileSync(dst, stagedAll.get(rel));
    }
    for (const rel of removed) rmrf(path.join(ROOT, rel));

    if (depsChanged) {
      log.info('Update: dependencies changed — running npm install…');
      await npmInstall();
    }

    let sha = remote.sha || '';
    if (!sha) {
      const c = await ghJson(`/repos/${REPO}/commits/${encodeURIComponent(remote.ref)}`, { allow404: true }).catch(() => null);
      sha = (c && c.sha) || '';
    }
    fs.writeFileSync(STATE_FILE, JSON.stringify({
      version: newVersion, sha, ref: remote.ref, mode: remote.mode, files: applicable, updatedAt: new Date().toISOString(),
    }, null, 2));
  } catch (e) {
    log.error('Update failed while applying — rolling back:', e.message);
    rollback(backupDir, created);
    if (depsChanged) await npmInstall().catch(() => {});
    throw e;
  }

  rmrf(tmp);
  pruneBackups(3);

  const touched = [...changed.map((c) => c.rel), ...removed];
  const codeOutsidePlugins = touched.some((rel) => /\.(js|cjs|mjs)$/.test(rel) && !rel.startsWith('plugins/'));
  return { version: newVersion, bullets, needsRestart: depsChanged || codeOutsidePlugins, changedCount: touched.length };
}

/* ------------------------------------------------------------------ */
/* reload / restart                                                   */
/* ------------------------------------------------------------------ */

/** Re-reads every plugin file in place — new commands appear without restarting. */
function hotReloadPlugins() {
  const dir = path.join(ROOT, 'plugins') + path.sep;
  for (const key of Object.keys(require.cache)) if (key.startsWith(dir)) delete require.cache[key];
  clearCommands();
  loadPlugins(path.join(ROOT, 'plugins'));
}

function restartProcess() {
  const exit = () => process.exit(0);
  if (process.env.pm_id !== undefined) {
    try {
      const p = spawn('pm2', ['restart', String(process.env.pm_id), '--update-env'], {
        detached: true, stdio: 'ignore', shell: process.platform === 'win32',
      });
      p.on('error', exit);
      p.unref();
      setTimeout(exit, 10000); // PM2 normally kills us first
      return;
    } catch (_) { return exit(); }
  }
  setTimeout(exit, 1500); // panels, Docker, Heroku, Render, Railway… restart the process for us
}

/** After a restart, tell the owner the update finished. */
function watchPendingNotice() {
  if (global.__popkidUpdateWatcher || !fs.existsSync(PENDING_FILE)) return;
  global.__popkidUpdateWatcher = true;
  let tries = 0;
  const timer = setInterval(async () => {
    tries++;
    try {
      if (tries > 80) { clearInterval(timer); return rmrf(PENDING_FILE); }
      const sock = require('../lib/bot').getSock();
      if (!state.connected || !sock || !sock.user) return;
      const pending = readJson(PENDING_FILE);
      if (!pending) return clearInterval(timer);
      await sleep(2500);
      const kept = cmpVer(localVersion(), pending.version) >= 0;
      await sock.sendMessage(pending.chat, { text: kept ? MSG.success(localVersion(), pending.bullets) : MSG.notKept });
      rmrf(PENDING_FILE);
      clearInterval(timer);
    } catch (e) {
      log.warn('Update notice failed:', e.message);
    }
  }, 3000);
  if (timer.unref) timer.unref();
}
watchPendingNotice();

/* ------------------------------------------------------------------ */
/* command                                                            */
/* ------------------------------------------------------------------ */

cmd({
  pattern: 'update',
  name: 'update',
  alias: ['upgrade', 'selfupdate'],
  category: 'Owner',
  desc: 'Update the bot to the latest version',
  owner: true,
  filename: __filename
}, async (sock, m) => {
  const sub = (m.args[0] || '').toLowerCase();
  if (busy) return m.reply(MSG.busy);
  busy = true;
  let holdingLock = false;
  let restarting = false;

  try {
    await m.reply(MSG.checking);

    const remote = await getRemote();
    const st = readJson(STATE_FILE) || {};
    const available = sub === 'force' || updateAvailable(localVersion(), remote, st);

    if (!available) return await m.reply(MSG.upToDate);
    if (sub === 'check') return await m.reply(MSG.foundCheck(remote.version, m.prefix));

    await m.reply(MSG.found(remote.version));

    if (!acquireLock()) return await m.reply(MSG.busy);
    holdingLock = true;

    const result = await applyUpdate(remote, st);
    log.ok(`Update applied: ${localVersion()} (${result.changedCount} file(s) changed)`);

    if (!result.needsRestart) {
      // only plugins/docs changed → load the new commands live
      hotReloadPlugins();
      await m.reply(MSG.success(result.version, result.bullets));
    } else {
      fs.mkdirSync(WORK, { recursive: true });
      fs.writeFileSync(PENDING_FILE, JSON.stringify({ chat: m.chat, version: result.version, bullets: result.bullets }));
      await m.reply(MSG.restarting);
      restarting = true;
      releaseLock();
      holdingLock = false;
      restartProcess();
    }
  } catch (e) {
    log.error('Update error:', e.message || e);
    await m.reply(MSG.failed).catch(() => {});
  } finally {
    if (holdingLock) releaseLock();
    if (!restarting) busy = false;
  }
});

module.exports = { _internals: { unzip, cleanLines, cmpVer, parseVer, protection, updateAvailable } };
