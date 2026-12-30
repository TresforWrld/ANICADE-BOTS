'use strict';
/* ANICADE Bots — Telegram bot for linking ANICADE WhatsApp bots.
 * Env: TELEGRAM_BOT_TOKEN (from @BotFather), TELEGRAM_ADMIN_ID (optional).
 * Long polling: no public URL/webhook needed, runs on KataBump as-is. */
const http = require('http');
const bots = require('./bots.config');
const { makeTelegram } = require('./lib/telegram');
const { makeFlow } = require('./lib/flow');
const { startPairing } = require('./lib/pairing');

// Never die silently on a stray rejection/exception from pairing or polling.
process.on('unhandledRejection', (e) => console.error('[UNHANDLED]', e?.message || e));
process.on('uncaughtException', (e) => console.error('[UNCAUGHT]', e?.message || e));

const token = process.env.TELEGRAM_BOT_TOKEN;
if (!token) {
  console.error('TELEGRAM_BOT_TOKEN missing. Create the bot with @BotFather on Telegram (/newbot), then set the token in the environment.');
  process.exit(1);
}

if (process.env.PORT) {
  http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('ANICADE Bots is running.\n');
  }).listen(Number(process.env.PORT), () => console.log(`[HTTP] Health server on port ${process.env.PORT}`));
}

const telegram = makeTelegram(token);
const flow = makeFlow({
  bots,
  telegram,
  startPairing: ({ bot, number }) => startPairing({ bot, number }),
  adminId: process.env.TELEGRAM_ADMIN_ID,
});

telegram.tg('getMe').then((me) => {
  console.log(`🤖 ANICADE Bots live as @${me.username} — linking: ${bots.map((b) => b.name).join(', ')}`);
}).catch((e) => console.error('[TELEGRAM]', e.message));

telegram.poll(flow.onUpdate);
