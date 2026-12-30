'use strict';
/* WhatsApp pairing engine (Baileys), adapted from the proven TRESFOR-XD-LINK
 * server: request a pairing code for a number, survive the restartRequired
 * (515) close after the user enters it, then export creds.json as a
 * SESSION_ID ("<PREFIX>:~<base64>") and wipe the temp auth dir.
 * The session is only ever returned to the caller — never logged or stored.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PAIR_TIMEOUT_MS = 10 * 60 * 1000;

function formatCode(code) {
  const clean = String(code || '').replace(/[^A-Za-z0-9]/g, '');
  return clean.match(/.{1,4}/g)?.join('-') || clean;
}

/**
 * Start pairing. Returns { id, code, done } where `done` resolves with
 * { sessionId, number } on link, or rejects with Error('timeout'|'failed'|'cancelled').
 * `baileys` is injectable for tests.
 */
async function startPairing({ bot, number, baileys, baseDir, timeoutMs = PAIR_TIMEOUT_MS, onStatus }) {
  const B = baileys || require('@whiskeysockets/baileys');
  const pino = require('pino');
  const id = crypto.randomBytes(8).toString('hex');
  const dir = path.join(baseDir || path.join(__dirname, '..', 'sessions'), id);
  fs.mkdirSync(dir, { recursive: true });

  let settled = false;
  let sock = null;
  let reconnects = 0;
  let resolveDone, rejectDone;
  const done = new Promise((res, rej) => { resolveDone = res; rejectDone = rej; });

  const cleanup = () => {
    try { sock?.end?.(); } catch (_) {}
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) {}
  };
  const fail = (reason) => {
    if (settled) return;
    settled = true;
    clearTimeout(timer);
    cleanup();
    rejectDone(new Error(reason));
  };
  const timer = setTimeout(() => fail('timeout'), timeoutMs);
  timer.unref?.();

  const connect = async () => {
    const { state, saveCreds } = await B.useMultiFileAuthState(dir);
    const { version } = await B.fetchLatestBaileysVersion().catch(() => ({ version: undefined }));
    sock = B.makeWASocket({
      version,
      auth: state,
      logger: pino({ level: 'silent' }),
      browser: B.Browsers.ubuntu('Chrome'),
      syncFullHistory: false,
      markOnlineOnConnect: false,
      generateHighQualityLinkPreview: false,
    });
    sock.ev.on('creds.update', saveCreds);
    sock.ev.on('connection.update', async (update) => {
      const { connection, lastDisconnect } = update || {};
      if (connection === 'open') {
        if (settled) return;
        // Let creds.update flush the final registered creds.
        await new Promise((r) => setTimeout(r, 1200));
        try {
          const creds = fs.readFileSync(path.join(dir, 'creds.json'));
          const parsed = JSON.parse(creds.toString('utf8'));
          if (!parsed.registered && !parsed.account) throw new Error('creds not registered');
          const sessionId = `${bot.sessionPrefix}:~` + creds.toString('base64');
          settled = true;
          clearTimeout(timer);
          // Confirm on WhatsApp itself, then wipe everything server-side.
          await sock.sendMessage(`${number}@s.whatsapp.net`, {
            text: `✅ *${bot.name} linked successfully!*\n\nYour SESSION_ID was sent to you on Telegram. Keep it private — never share it.\n\n> *© ᴘᴏᴡᴇʀᴇᴅ ʙʏ ᴀɴɪᴄᴀᴅᴇ ᴛᴇᴄʜ*`,
          }).catch(() => {});
          cleanup();
          resolveDone({ sessionId, number });
        } catch (_) { fail('failed'); }
      } else if (connection === 'close') {
        if (settled) return;
        const code = lastDisconnect?.error?.output?.statusCode;
        if (code === B.DisconnectReason?.loggedOut) return fail('failed');
        // After the pair code is entered WhatsApp closes with
        // restartRequired (515): reconnect with the same auth dir.
        if (reconnects < 5) {
          reconnects += 1;
          onStatus?.('reconnecting');
          setTimeout(() => { if (!settled) connect().catch(() => fail('failed')); }, 1500).unref?.();
        } else fail('failed');
      }
    });
    return sock;
  };

  const first = await connect();
  await new Promise((r) => setTimeout(r, 1500));
  let code;
  try {
    code = await first.requestPairingCode(number, bot.pairCode);
  } catch (e) {
    fail('failed');
    throw e;
  }
  return { id, code: formatCode(code), done, cancel: () => fail('cancelled') };
}

module.exports = { startPairing, formatCode, PAIR_TIMEOUT_MS };
