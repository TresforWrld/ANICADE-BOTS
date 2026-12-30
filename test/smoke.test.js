'use strict';
/* Mocked end-to-end: Telegram + Baileys faked, real flow + pairing code. */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const bots = require('../bots.config');
const { makeFlow, normalizeNumber, mono, pairingCodeText } = require('../lib/flow');
const { startPairing, formatCode } = require('../lib/pairing');

const tick = () => new Promise((r) => setTimeout(r, 30));

function fakeTelegram() {
  const sent = [];
  return {
    sent,
    send: async (chatId, text, extra) => { sent.push({ chatId, text, extra }); return { message_id: sent.length }; },
    answerCallback: async () => {},
    getChatMember: async () => ({ status: 'member' }),
  };
}

function fakeBaileys({ linkAfterCode = true } = {}) {
  const handlers = {};
  const sock = {
    ev: { on: (ev, fn) => { handlers[ev] = fn; } },
    end: () => {},
    sendMessage: async () => ({}),
    requestPairingCode: async (number, custom) => {
      assert.strictEqual(custom.length, 8, 'custom pair code must be 8 chars');
      if (linkAfterCode) {
        setTimeout(async () => {
          // Simulate WhatsApp: 515 restart close, then open with registered creds.
          await handlers['connection.update']({ connection: 'close', lastDisconnect: { error: { output: { statusCode: 515 } } } });
          setTimeout(() => handlers['connection.update']({ connection: 'open' }), 1700);
        }, 10);
      }
      return custom;
    },
  };
  return {
    makeWASocket: () => {
      // Real Baileys emits a QR once the registration handshake is ready;
      // the pairing engine waits for that signal before requesting a code.
      setTimeout(() => handlers['connection.update']?.({ qr: 'mock-qr' }), 5);
      return sock;
    },
    useMultiFileAuthState: async (dir) => {
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'creds.json'),
        JSON.stringify({ registered: true, account: {}, me: { id: '260977123456:1@s.whatsapp.net' } }));
      return { state: { creds: {}, keys: {} }, saveCreds: async () => {} };
    },
    fetchLatestBaileysVersion: async () => ({ version: [2, 3000, 0] }),
    Browsers: { ubuntu: () => ['Ubuntu', 'Chrome', '1'] },
    DisconnectReason: { loggedOut: 401 },
  };
}

(async () => {
  // Number validation
  assert.strictEqual(normalizeNumber('+260 977 123 456'), '260977123456');
  assert.strictEqual(normalizeNumber('0977123456'), null);
  assert.strictEqual(normalizeNumber('123'), null);
  assert.strictEqual(formatCode('TRESFOR2'), 'TRES-FOR2');
  assert.ok(mono('ACCESS GRANTED!').includes('𝙰𝙲𝙲𝙴𝚂𝚂'));
  const codeText = pairingCodeText(bots[0], '260977123456', 'TRES-FOR2');
  assert.ok(codeText.includes('𝙰𝙲𝙲𝙴𝚂𝚂 𝙶𝚁𝙰𝙽𝚃𝙴𝙳!'));
  assert.ok(codeText.includes('𝚈𝙾𝚄 𝙷𝙰𝚅𝙴 𝙹𝙾𝙸𝙽𝙴𝙳 𝙴𝚅𝙴𝚁𝚈𝚃𝙷𝙸𝙽𝙶 𝚁𝙴𝚀𝚄𝙸𝚁𝙴𝙳.'));
  assert.ok(codeText.includes('𝙿𝙰𝙸𝚁𝙸𝙽𝙶 𝙲𝙾𝙳𝙴 𝙶𝙴𝙽𝙴𝚁𝙰𝚃𝙴𝙳'));
  assert.ok(codeText.includes('260977123456') && codeText.includes('<code>TRES-FOR2</code>'));
  assert.ok(codeText.includes('𝙻𝙸𝙽𝙺𝙴𝙳 𝙳𝙴𝚅𝙸𝙲𝙴𝚂'));

  // Pairing engine: code -> 515 -> open -> SESSION_ID, temp dir wiped
  const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'anicade-bots-'));
  const pairing = await startPairing({
    bot: bots[0], number: '260977123456', baileys: fakeBaileys(), baseDir, timeoutMs: 15000,
  });
  assert.strictEqual(pairing.code, 'TRES-FOR2');
  const { sessionId } = await pairing.done;
  assert.ok(sessionId.startsWith('TRESFOR-XD:~'), 'session prefix');
  assert.strictEqual(fs.readdirSync(baseDir).length, 0, 'temp session wiped');

  // Full Telegram flow: /start -> pick BUSINESS-MODE -> number -> code -> SESSION_ID + deploy
  const telegram = fakeTelegram();
  const flow = makeFlow({
    bots, telegram, adminId: '42',
    startPairing: ({ bot, number }) =>
      startPairing({ bot, number, baileys: fakeBaileys(), baseDir, timeoutMs: 15000 }),
  });
  await flow.onUpdate({ message: { chat: { id: 7 }, from: { id: 7 }, text: '/start' } });
  assert.ok(telegram.sent.at(-1).text.includes('ANICADE Tech'), 'required channel gate first');
  assert.ok(JSON.stringify(telegram.sent.at(-1).extra).includes('https://t.me/anicade_tech'));
  await flow.onUpdate({ callback_query: { id: '0', data: 'channel:check', from: { id: 7 }, message: { chat: { id: 7 } } } });
  assert.ok(telegram.sent.at(-1).text.includes('ANICADE Bots'));
  assert.ok(JSON.stringify(telegram.sent.at(-1).extra).includes('bot:business-mode'));

  await flow.onUpdate({ callback_query: { id: '1', data: 'bot:business-mode', message: { chat: { id: 7 } } } });
  assert.ok(telegram.sent.at(-1).text.includes('country code'));

  await flow.onUpdate({ message: { chat: { id: 7 }, from: { id: 7 }, text: '0977' } });
  assert.ok(telegram.sent.at(-1).text.includes("doesn't look right"));

  await flow.onUpdate({ message: { chat: { id: 7 }, from: { id: 7 }, text: '260977123456' } });
  const codeMsg = telegram.sent.find((m) => m.text.includes('BUSI-NESS'));
  assert.ok(codeMsg && codeMsg.text.includes('𝙻𝙸𝙽𝙺𝙴𝙳 𝙳𝙴𝚅𝙸𝙲𝙴𝚂'), 'business pair code sent');

  await new Promise((r) => setTimeout(r, 4500)); // 515 reconnect + creds flush
  const linkedMsg = telegram.sent.find((m) => m.text.includes('linked to +260977123456'));
  assert.ok(linkedMsg && linkedMsg.text.includes('BUSINESS-MODE:~'), 'SESSION_ID delivered');
  const deployMsg = telegram.sent.find((m) => m.text.includes('KataBump'));
  assert.ok(deployMsg && deployMsg.text.includes('OWNER_NUMBER'), 'deploy steps sent');
  assert.ok(deployMsg.text.includes('rl.katabump.fr/497e26'), 'referral link kept');

  // Cancel path
  const telegram2 = fakeTelegram();
  const flow2 = makeFlow({
    bots, telegram: telegram2,
    startPairing: ({ bot, number }) =>
      startPairing({ bot, number, baileys: fakeBaileys({ linkAfterCode: false }), baseDir, timeoutMs: 15000 }),
  });
  await flow2.onUpdate({ callback_query: { id: '2a', data: 'channel:check', from: { id: 9 }, message: { chat: { id: 9 } } } });
  await flow2.onUpdate({ callback_query: { id: '2', data: 'bot:tresfor-xd', message: { chat: { id: 9 } } } });
  await flow2.onUpdate({ message: { chat: { id: 9 }, from: { id: 9 }, text: '260977123456' } });
  await tick();
  await flow2.onUpdate({ callback_query: { id: '3', data: 'cancel', message: { chat: { id: 9 } } } });
  await tick();
  assert.ok(telegram2.sent.some((m) => m.text.includes('cancelled')), 'cancel reported');

  console.log('ALL PASS');
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
