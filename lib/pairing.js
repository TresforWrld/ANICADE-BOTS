'use strict';
/* WhatsApp pairing engine (Baileys): request a pairing code for a number,
 * survive the restartRequired (515) close after the user enters it, then
 * export creds.json as a SESSION_ID ("<PREFIX>:~<base64>") and wipe the
 * temp auth dir. The session is only ever returned to the caller — never
 * logged or stored.
 *
 * Two failure modes fixed 2026-12-30:
 * 1. Hosts behind an egress proxy (HTTPS_PROXY set, e.g. this VM) need a
 *    CONNECT proxy agent for the WhatsApp WebSocket, otherwise the TLS
 *    handshake dies with EPROTO "wrong version number" and every pairing
 *    fails with "Connection Closed". On KataBump no proxy env is set and
 *    the socket connects directly, unchanged.
 * 2. A fixed 1.5s sleep before requestPairingCode raced socket readiness
 *    (Baileys >=7.3 waits for WhatsApp's companion_hello reply, so a
 *    not-ready socket rejects). Now we wait for the QR/ready signal and
 *    retry the whole attempt with a fresh auth dir on early failure.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PAIR_TIMEOUT_MS = 10 * 60 * 1000;
const READY_TIMEOUT_MS = 30 * 1000;
const MAX_CODE_ATTEMPTS = 3;

function formatCode(code) {
  const clean = String(code || '').replace(/[^A-Za-z0-9]/g, '');
  return clean.match(/.{1,4}/g)?.join('-') || clean;
}

let proxyAgentPromise = null;
let versionPromise = null;
function getVersion(B) {
  if (!versionPromise) versionPromise = B.fetchLatestBaileysVersion().catch(() => ({ version: undefined }));
  return versionPromise;
}
function getProxyAgent() {
  const proxy = process.env.HTTPS_PROXY || process.env.https_proxy ||
    process.env.ALL_PROXY || process.env.all_proxy;
  if (!proxy) return Promise.resolve(undefined);
  if (!proxyAgentPromise) {
    proxyAgentPromise = import('https-proxy-agent')
      .then(({ HttpsProxyAgent }) => new HttpsProxyAgent(proxy))
      .catch((e) => {
        console.error('[PAIR] proxy agent unavailable:', e.message);
        return undefined;
      });
  }
  return proxyAgentPromise;
}

/**
 * Start pairing. Returns { id, code, done, cancel } where `done` resolves
 * with { sessionId, number } on link, or rejects with
 * Error('timeout'|'failed'|'cancelled'). `baileys` is injectable for tests.
 */
async function startPairing({ bot, number, baileys, baseDir, timeoutMs = PAIR_TIMEOUT_MS, onStatus, via = 'Telegram' }) {
  const B = baileys || require('@whiskeysockets/baileys');
  const pino = require('pino');
  const id = crypto.randomBytes(8).toString('hex');
  const root = baseDir || path.join(__dirname, '..', 'sessions');
  let dir = path.join(root, id);
  fs.mkdirSync(dir, { recursive: true });

  let settled = false;
  let sock = null;
  const allSocks = new Set();
  let reconnects = 0;
  let codeRequested = false;
  let resolveDone, rejectDone;
  const done = new Promise((res, rej) => { resolveDone = res; rejectDone = rej; });
  done.catch(() => {}); // caller still sees the rejection

  const cleanup = () => {
    for (const s of allSocks) { try { s.end?.(); } catch (_) {} }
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
    const { version } = await getVersion(B);
    const agent = baileys ? undefined : await getProxyAgent();
    let resolveReady, rejectReady;
    const ready = new Promise((res, rej) => { resolveReady = res; rejectReady = rej; });
    ready.catch(() => {});
    const readyTimer = setTimeout(
      () => rejectReady(new Error('socket not ready in time')), READY_TIMEOUT_MS);
    readyTimer.unref?.();

    sock = B.makeWASocket({
      version,
      auth: state,
      agent,
      logger: pino({ level: 'silent' }),
      browser: B.Browsers.ubuntu('Chrome'),
      syncFullHistory: false,
      markOnlineOnConnect: false,
      generateHighQualityLinkPreview: false,
    });
    allSocks.add(sock);
    sock.ev.on('creds.update', saveCreds);
    sock.ev.on('connection.update', async (update) => {
      const { connection, lastDisconnect, qr } = update || {};
      // QR emission means the registration handshake is up: safe to ask
      // WhatsApp for a pairing code.
      if (qr || connection === 'open') { clearTimeout(readyTimer); resolveReady(); }
      if (connection === 'open') {
        if (settled || !codeRequested) return;
        await new Promise((r) => setTimeout(r, 1200)); // creds flush
        try {
          const creds = fs.readFileSync(path.join(dir, 'creds.json'));
          const parsed = JSON.parse(creds.toString('utf8'));
          if (!parsed.registered && !parsed.account) throw new Error('creds not registered');
          const sessionId = `${bot.sessionPrefix}:~` + creds.toString('base64');
          settled = true;
          clearTimeout(timer);
          await sock.sendMessage(`${number}@s.whatsapp.net`, {
            text: `✅ *${bot.name} linked successfully!*\n\nYour SESSION_ID is shown on ${via}. Keep it private — never share it.\n\n> *© ᴘᴏᴡᴇʀᴇᴅ ʙʏ ᴀɴɪᴄᴀᴅᴇ ᴛᴇᴄʜ*`,
          }).catch(() => {});
          cleanup();
          resolveDone({ sessionId, number });
        } catch (_) { fail('failed'); }
      } else if (connection === 'close') {
        clearTimeout(readyTimer);
        const code = lastDisconnect?.error?.output?.statusCode;
        if (!codeRequested) {
          rejectReady(lastDisconnect?.error || new Error('connection closed before pairing'));
          return;
        }
        if (settled) return;
        if (code === B.DisconnectReason?.loggedOut) return fail('failed');
        // 515 restartRequired after the code is entered: reconnect same dir.
        if (reconnects < 5) {
          reconnects += 1;
          onStatus?.('reconnecting');
          setTimeout(() => { if (!settled) connect().catch(() => fail('failed')); }, 1500).unref?.();
        } else fail('failed');
      }
    });
    return { sock, ready };
  };

  let lastError = null;
  for (let attempt = 1; attempt <= MAX_CODE_ATTEMPTS && !settled; attempt++) {
    try {
      const { sock: first, ready } = await connect();
      await ready;
      const code = await first.requestPairingCode(number, bot.pairCode);
      codeRequested = true;
      return { id, code: formatCode(code), done, cancel: () => fail('cancelled') };
    } catch (e) {
      lastError = e;
      console.error(`[PAIR] ${bot.id} attempt ${attempt}/${MAX_CODE_ATTEMPTS} failed:`,
        e?.message || e, e?.output?.statusCode || '');
      try { sock?.end?.(); } catch (_) {}
      if (attempt < MAX_CODE_ATTEMPTS) {
        // Fresh auth dir: a half-registered creds.me must not leak into
        // the next attempt.
        try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) {}
        dir = path.join(root, `${id}-${attempt}`);
        fs.mkdirSync(dir, { recursive: true });
        await new Promise((r) => setTimeout(r, 1500 * attempt));
      }
    }
  }
  fail('failed');
  throw lastError || new Error('pairing failed');
}

module.exports = { startPairing, formatCode, PAIR_TIMEOUT_MS };
