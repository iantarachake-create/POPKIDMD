# POPKID MD

WhatsApp multi-device bot (Baileys) with auto-loading plugins and an auto-generated menu.

## Setup
1. Get a session ID from the POPKID MD pairing site (`POPKID-MD;;;...`).
2. Set the variables (see `.env.example`): `SESSION_ID`, `OWNER_NUMBER`, optionally `PREFIX`, `MODE`, `TIMEZONE`.
3. `npm install` then `npm start`.

On connect, the owner receives the **POPKID BOT IS CONNECTED** message.

## Adding commands
Drop a file in `plugins/` (sub-folders work too). It is loaded automatically and appears in `.menu`.

```js
const { cmd } = require('../arslan');
cmd({ pattern: 'hi', alias: ['hello'], category: 'General', desc: 'Say hi', filename: __filename },
  async (sock, m) => { await m.reply('Hello!'); });
```
Optional flags: `owner`, `group`, `admin`, `botAdmin`, `private`, `hidden`.
Useful on `m`: `reply()`, `react()`, `text`, `args`, `quoted`, `mentions`, `getTarget()`, `isOwner`, `isGroup`, `isAdmin`, `participants`.

## Deploy
- **Panel (Pterodactyl etc.)**: upload files, startup command `node index.js`, add variables.
- **Render**: New → Blueprint (uses `render.yaml`), fill `SESSION_ID` and `OWNER_NUMBER`. Free web services sleep; set `APP_URL` for the self-ping.
- **Heroku**: deploy from GitHub (uses `Procfile`/`app.json`), set Config Vars, keep the `web` dyno on.
- **Railway**: deploy from GitHub (uses `railway.json`), add Variables.
- **VPS**: `npm i && npm i -g pm2 && pm2 start index.js --name popkid-md && pm2 save`
- **Docker**: `docker build -t popkid-md . && docker run -d --env-file .env popkid-md`

Hosts with no persistent disk re-create the session from `SESSION_ID` on each start. Persistent hosts (VPS/panel) keep the stored session and only overwrite it when `SESSION_ID` belongs to a different account.
