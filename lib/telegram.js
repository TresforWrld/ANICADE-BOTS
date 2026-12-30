'use strict';
/* Minimal Telegram Bot API client (fetch, no dependencies).
 * Long polling is used instead of a webhook so the bot runs anywhere —
 * KataBump included — without needing a public HTTPS URL. */
function makeTelegram(token, fetchImpl) {
  const doFetch = fetchImpl || fetch;
  async function tg(method, body) {
    const r = await doFetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body || {}),
    });
    const j = await r.json().catch(() => ({}));
    if (!j.ok) throw new Error(j.description || `${method} failed`);
    return j.result;
  }
  return {
    tg,
    send: (chatId, text, extra) =>
      tg('sendMessage', { chat_id: chatId, text, parse_mode: 'HTML', disable_web_page_preview: true, ...(extra || {}) }),
    edit: (chatId, messageId, text, extra) =>
      tg('editMessageText', { chat_id: chatId, message_id: messageId, text, parse_mode: 'HTML', disable_web_page_preview: true, ...(extra || {}) }).catch(() => {}),
    getChatMember: (chatId, userId) => tg('getChatMember', { chat_id: chatId, user_id: userId }),
    answerCallback: (id, text) => tg('answerCallbackQuery', { callback_query_id: id, text: text || '' }).catch(() => {}),
    async poll(onUpdate) {
      let offset = 0;
      let failures = 0;
      for (;;) {
        try {
          const updates = await tg('getUpdates', {
            offset, timeout: 50, allowed_updates: ['message', 'callback_query'],
          });
          failures = 0;
          for (const u of updates) {
            offset = u.update_id + 1;
            try { await onUpdate(u); } catch (e) { console.error('[UPDATE]', e?.message || e); }
          }
        } catch (e) {
          failures += 1;
          console.error(`[POLL] ${new Date().toISOString()} failure ${failures}:`, e?.message || e);
          // Back off, but never give up: a dead poll loop = a dead bot.
          await new Promise((r) => setTimeout(r, Math.min(3000 * failures, 30000)));
        }
      }
    },
  };
}
const esc = (s) => String(s || '').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
module.exports = { makeTelegram, esc };
