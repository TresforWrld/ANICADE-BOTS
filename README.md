# 🤖 ANICADE Bots

**Telegram bot for linking ANICADE WhatsApp bots** — TRESFOR-XD, BUSINESS-MODE,
and every ANICADE bot created in future (add one entry in `bots.config.js`).

By **TresforWrld / ANICADE TECH** · Powered by ANICADE™ TECH

## How it works (user flow)

1. User opens the Telegram bot and taps **/start**.
2. Follows the required **ANICADE Tech** channel (https://t.me/anicade_tech) and taps **I have followed** (verified via Telegram when the bot is a channel admin; otherwise honest self-confirm).
3. Picks a bot: 🤖 **TRESFOR-XD** or 💼 **BUSINESS-MODE**.
4. Sends their WhatsApp number with country code (e.g. `260977123456`).
5. Bot replies with an 8-character **pairing code** (`TRES-FOR2` / `BUSI-NESS`).
6. User enters it on WhatsApp: **Settings → Linked Devices → Link a device →
   "Link with phone number instead"**.
7. Bot detects the link and sends the **SESSION_ID** (tap to copy) plus
   step-by-step free **KataBump** deploy instructions for that bot.
8. User deploys with `SESSION_ID` in the environment and tests (`.menu` /
   `.business`).

Security: one active pairing per chat, rate limits per number/chat, 10-minute
code expiry, temp session wiped from the server right after delivery, and the
SESSION_ID is sent only to the requesting chat — never logged.

## Setup (owner, one time)

1. On Telegram, open **@BotFather** → `/newbot` → name it **ANICADE Bots**,
   username e.g. `@ANICADEBotsBot` (must end in `bot`; if taken, try
   `@ANICADEBotsLinkBot` / `@TresforBotsBot`).
2. Copy the token BotFather gives you. **Never share or commit it.**
3. Set the profile photo in BotFather: `/setuserpic` (yellow logo).
4. Deploy this repo on KataBump (https://rl.katabump.fr/497e26 — free Node.js
   server, GitHub optional, no Render account needed):
   - Environment: `TELEGRAM_BOT_TOKEN=<token from BotFather>`
   - Optional: `TELEGRAM_ADMIN_ID=<your Telegram user ID>` for `/admin` stats
     (get your ID from @userinfobot).
   - `npm install` then `npm start`.
5. Run `TELEGRAM_BOT_TOKEN=<token> node setup.js` once to set the command
   list and descriptions.
6. Open your bot on Telegram, `/start`, and link a test number.

Long polling is used (no webhook), so it runs on KataBump without a public
HTTPS URL. If `PORT` is set, a health page is served on it.

## Adding a future bot

Add one entry to `bots.config.js` (name, repo, session prefix, 8-character
pair code, deploy env vars, test command). The WhatsApp bot must restore
creds from a `SESSION_ID` environment variable (`<PREFIX>:~<base64 creds>`) —
TRESFOR-XD already does; BUSINESS-MODE support is in its `index.js`.

## Notes

- Existing ANICADE Telegram bots (@ANICADEStoreBot, @ANICADEGuardianBot) are
  separate and untouched — this is a new, dedicated linking bot.
- Pairing uses Baileys `requestPairingCode`, same proven engine as the
  TRESFOR-XD linking site, including the restart-required (515) reconnect.
- `npm test` runs mocked end-to-end tests (Telegram + WhatsApp faked).

## Web linking site (no Telegram needed)
`npm run web` (PORT env, default 8080) serves a page where anyone picks a bot,
enters their WhatsApp number, gets a pairing code, links on WhatsApp, and
receives their SESSION_ID + KataBump deploy steps. Deploy this repo on
KataBump (Node.js, start command `node web.js`) to host it publicly.
