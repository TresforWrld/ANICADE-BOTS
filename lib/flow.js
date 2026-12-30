'use strict';
/* ANICADE Bots conversation flow:
 * /start -> pick a bot -> enter WhatsApp number -> pairing code ->
 * linked -> SESSION_ID + KataBump deploy steps.
 * One active pairing per chat; rate-limited per number and per chat.
 * The SESSION_ID is sent only to the requesting chat and never logged.
 */
const { esc } = require('./telegram');

const KATABUMP = 'https://rl.katabump.fr/497e26';

function normalizeNumber(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length < 9 || digits.length > 15) return null;
  if (digits.startsWith('0')) return null; // needs country code
  return digits;
}

function botKeyboard(bots) {
  return {
    inline_keyboard: [
      ...bots.map((b) => [{ text: `${b.emoji} Link ${b.name}`, callback_data: `bot:${b.id}` }]),
      [{ text: '❓ How it works', callback_data: 'help' }],
    ],
  };
}

function deployText(bot, number) {
  const envLines = bot.deployEnv
    .map((k) => (k === 'OWNER_NUMBER' ? `• <code>OWNER_NUMBER</code> = <code>${number}</code>` : `• <code>${k}</code> = the SESSION_ID above`))
    .join('\n');
  return [
    `🚀 <b>Deploy ${esc(bot.name)} on KataBump (free)</b>`,
    `1. Create a free Node.js server: ${KATABUMP}`,
    `   (GitHub is optional — you do <b>not</b> need a Render account.)`,
    `2. Clone/upload this repo: ${bot.repo}`,
    `3. Set environment variables:\n${envLines}`,
    `4. Run <code>npm install</code> then <code>npm start</code>.`,
    `5. ${esc(bot.afterDeploy)}`,
  ].join('\n');
}

function makeFlow({ bots, telegram, startPairing, adminId }) {
  const chats = new Map(); // chatId -> { step, bot, cancel }
  const attemptsByNumber = new Map();
  const attemptsByChat = new Map();
  const stats = { linked: 0, failed: 0 };

  function rateLimited(map, key, limit, windowMs) {
    const now = Date.now();
    const list = (map.get(key) || []).filter((t) => now - t < windowMs);
    list.push(now);
    map.set(key, list);
    return list.length > limit;
  }

  async function showMenu(chatId) {
    chats.set(chatId, { step: 'menu' });
    await telegram.send(chatId,
      `👋 <b>Welcome to ANICADE Bots</b>\n\n` +
      `Link an ANICADE WhatsApp bot to your number right here — no website needed.\n\n` +
      bots.map((b) => `${b.emoji} <b>${esc(b.name)}</b> — ${esc(b.about)}`).join('\n') +
      `\n\nTap a bot to start linking 👇`,
      { reply_markup: botKeyboard(bots) });
  }

  async function showHelp(chatId) {
    await telegram.send(chatId,
      `❓ <b>How linking works</b>\n\n` +
      `1. Pick a bot and send your WhatsApp number (with country code).\n` +
      `2. I give you an 8-character pairing code.\n` +
      `3. On WhatsApp: <b>Settings → Linked Devices → Link a device → "Link with phone number instead"</b> and enter the code.\n` +
      `4. I send your <b>SESSION_ID</b> plus free KataBump deploy steps.\n\n` +
      `🔒 Your SESSION_ID is your bot's key. Never share it with anyone — not even someone claiming to be ANICADE TECH.`,
      { reply_markup: botKeyboard(bots) });
  }

  async function beginPairing(chatId, bot, number) {
    if (rateLimited(attemptsByNumber, number, 3, 10 * 60 * 1000) ||
        rateLimited(attemptsByChat, chatId, 5, 60 * 60 * 1000)) {
      await telegram.send(chatId, '⏳ Too many attempts. Please wait a few minutes and try /start again.');
      chats.set(chatId, { step: 'menu' });
      return;
    }
    await telegram.send(chatId, `⏳ Generating your ${esc(bot.name)} pairing code for <b>+${number}</b>…`);
    let pairing;
    try {
      pairing = await startPairing({ bot, number });
    } catch (_) {
      stats.failed += 1;
      chats.set(chatId, { step: 'menu' });
      await telegram.send(chatId, '❌ Could not get a pairing code. Check the number and try /start again.',
        { reply_markup: botKeyboard(bots) });
      return;
    }
    chats.set(chatId, { step: 'pairing', bot, cancel: pairing.cancel });
    await telegram.send(chatId,
      `🔑 Your ${esc(bot.name)} pairing code:\n\n<code>${pairing.code}</code>\n\n` +
      `On WhatsApp (<b>+${number}</b>):\n` +
      `<b>Settings → Linked Devices → Link a device → "Link with phone number instead"</b>\n` +
      `then enter the code above.\n\n` +
      `⏱ The code expires in 10 minutes. I'll message you here the moment it links.`,
      { reply_markup: { inline_keyboard: [[{ text: '✖ Cancel', callback_data: 'cancel' }]] } });

    pairing.done.then(async ({ sessionId }) => {
      stats.linked += 1;
      chats.set(chatId, { step: 'menu' });
      await telegram.send(chatId,
        `✅ <b>${esc(bot.name)} linked to +${number}!</b>\n\n` +
        `Your SESSION_ID (tap to copy):\n<code>${esc(sessionId)}</code>\n\n` +
        `🔒 Keep it private — anyone with it controls your bot. ` +
        `Save it somewhere safe, then delete it from this chat if you like.`);
      await telegram.send(chatId, deployText(bot, number),
        { reply_markup: botKeyboard(bots) });
    }).catch(async (e) => {
      stats.failed += 1;
      if (chats.get(chatId)?.step === 'pairing') chats.set(chatId, { step: 'menu' });
      const msg = e.message === 'timeout'
        ? '⌛ That pairing code expired before it was entered.'
        : e.message === 'cancelled'
          ? '✖ Pairing cancelled.'
          : '❌ Linking failed. Make sure WhatsApp is updated and the number is correct.';
      await telegram.send(chatId, `${msg}\nTap below to try again 👇`,
        { reply_markup: botKeyboard(bots) });
    });
  }

  async function onUpdate(update) {
    const cb = update.callback_query;
    if (cb) {
      const chatId = cb.message?.chat?.id;
      await telegram.answerCallback(cb.id);
      if (!chatId) return;
      const data = cb.data || '';
      if (data === 'help') return showHelp(chatId);
      if (data === 'cancel') {
        chats.get(chatId)?.cancel?.();
        chats.set(chatId, { step: 'menu' });
        return;
      }
      if (data.startsWith('bot:')) {
        const bot = bots.find((b) => b.id === data.slice(4));
        if (!bot) return showMenu(chatId);
        if (chats.get(chatId)?.step === 'pairing') {
          return telegram.send(chatId, '⏳ A pairing is already in progress. Finish it or tap Cancel first.');
        }
        chats.set(chatId, { step: 'number', bot });
        return telegram.send(chatId,
          `${bot.emoji} <b>${esc(bot.name)}</b>\n${esc(bot.about)}\n\n` +
          `Send the WhatsApp number to link, with country code.\nExample: <code>260977123456</code>`,
          { reply_markup: { inline_keyboard: [[{ text: '✖ Cancel', callback_data: 'cancel' }]] } });
      }
      return;
    }

    const msg = update.message;
    if (!msg?.chat?.id || typeof msg.text !== 'string') return;
    const chatId = msg.chat.id;
    const text = msg.text.trim();
    const state = chats.get(chatId) || { step: 'menu' };

    if (text === '/admin' && adminId && String(msg.from?.id) === String(adminId)) {
      return telegram.send(chatId, `📊 Linked: ${stats.linked} · Failed/expired: ${stats.failed} · Active chats: ${chats.size}`);
    }
    if (['/start', '/menu', '/link'].includes(text.split(/\s+/)[0])) return showMenu(chatId);
    if (text === '/help') return showHelp(chatId);
    if (text === '/cancel') {
      state.cancel?.();
      chats.set(chatId, { step: 'menu' });
      return telegram.send(chatId, '✖ Cancelled.', { reply_markup: botKeyboard(bots) });
    }

    if (state.step === 'number') {
      const number = normalizeNumber(text);
      if (!number) {
        return telegram.send(chatId,
          '⚠️ That number doesn\'t look right. Send it with country code, digits only.\nExample: <code>260977123456</code>');
      }
      return beginPairing(chatId, state.bot, number);
    }
    if (state.step === 'pairing') {
      return telegram.send(chatId, '⏳ Waiting for you to enter the pairing code on WhatsApp…');
    }
    return showMenu(chatId);
  }

  return { onUpdate, _chats: chats, _stats: stats };
}

module.exports = { makeFlow, normalizeNumber, deployText, KATABUMP };
