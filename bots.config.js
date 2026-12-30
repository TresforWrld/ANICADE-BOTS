'use strict';
/* ANICADE Bots registry — add a future WhatsApp bot by adding one entry here.
 * sessionPrefix: SESSION_ID starts with "<sessionPrefix>:~" (bot must restore
 *   creds from SESSION_ID env, like TRESFOR-XD does).
 * pairCode: custom pairing code, exactly 8 alphanumeric characters.
 * deployEnv: env vars the user sets on KataBump (SESSION_ID is added for them).
 */
module.exports = [
  {
    id: 'tresfor-xd',
    name: 'TRESFOR-XD',
    emoji: '🤖',
    about: 'Full WhatsApp bot — 650+ commands, downloaders, games, group tools.',
    repo: 'https://github.com/TresforWrld/TRESFOR-XD',
    sessionPrefix: 'TRESFOR-XD',
    pairCode: 'TRESFOR2',
    deployEnv: ['SESSION_ID'],
    testCommand: '.menu',
    afterDeploy: 'Send .menu in any chat to confirm the bot is alive.',
  },
  {
    id: 'business-mode',
    name: 'BUSINESS-MODE',
    emoji: '💼',
    about: 'WhatsApp business assistant — auto-replies, catalogue, orders, bookings, invoices.',
    repo: 'https://github.com/TresforWrld/BUSINESS-MODE',
    sessionPrefix: 'BUSINESS-MODE',
    pairCode: 'BUSINESS',
    deployEnv: ['SESSION_ID', 'OWNER_NUMBER'],
    testCommand: '.business',
    afterDeploy: 'Send yourself .business, finish the setup wizard, then .business on. Test from another number.',
  },
];
