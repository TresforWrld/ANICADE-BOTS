'use strict';
/* One-time BotFather profile setup. Run after creating the bot:
 *   TELEGRAM_BOT_TOKEN=xxx node setup.js
 * Sets command list, description and short description. Profile photo is
 * set in @BotFather (/setuserpic) — use the yellow BUSINESS-MODE style logo. */
const { makeTelegram } = require('./lib/telegram');
const token = process.env.TELEGRAM_BOT_TOKEN;
if (!token) { console.error('Set TELEGRAM_BOT_TOKEN first.'); process.exit(1); }
const telegram = makeTelegram(token);
(async () => {
  const me = await telegram.tg('getMe');
  await telegram.tg('setMyCommands', { commands: [
    { command: 'start', description: 'Link a WhatsApp bot' },
    { command: 'link', description: 'Link a WhatsApp bot' },
    { command: 'help', description: 'How linking works' },
    { command: 'cancel', description: 'Cancel current pairing' },
  ] });
  await telegram.tg('setMyDescription', {
    description: 'Link ANICADE WhatsApp bots to your number: TRESFOR-XD, BUSINESS-MODE and future ANICADE bots. Get your pairing code and SESSION_ID here, plus free KataBump deploy steps. Powered by ANICADE TECH.',
  });
  await telegram.tg('setMyShortDescription', {
    short_description: 'Link TRESFOR-XD & BUSINESS-MODE WhatsApp bots. By ANICADE TECH.',
  });
  console.log(`✅ @${me.username} profile set. Now set the photo in @BotFather with /setuserpic.`);
})().catch((e) => { console.error(e.message); process.exit(1); });
