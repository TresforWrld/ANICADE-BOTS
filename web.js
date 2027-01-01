'use strict';
/* ANICADE Bots — web linking site (no Telegram needed).
 * Pick a bot, enter WhatsApp number, get pairing code, link on WhatsApp,
 * SESSION_ID + KataBump deploy steps shown once on this page.
 * Zero dependencies beyond the pairing engine. PORT env, default 8080.
 * Sessions live in memory only, keyed by an unguessable id, wiped after
 * delivery or 10 minutes. Never logged.
 */
const http = require('http');
const crypto = require('crypto');
const bots = require('./bots.config');
const { startPairing } = require('./lib/pairing');

const PORT = process.env.PORT || 8080;
const jobs = new Map(); // id -> {status, sessionId?, bot, number, expires}
const hits = new Map(); // ip -> [timestamps]

function rateLimited(ip) {
  const now = Date.now();
  const list = (hits.get(ip) || []).filter((t) => now - t < 10 * 60 * 1000);
  list.push(now);
  hits.set(ip, list);
  return list.length > 5;
}

setInterval(() => {
  const now = Date.now();
  for (const [id, j] of jobs) if (j.expires < now) jobs.delete(id);
}, 60 * 1000).unref();

function json(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(body);
}

const PAGE = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Link your bot — ANICADE TECH</title>
<meta name="description" content="Link your WhatsApp to TRESFOR-XD or BUSINESS-MODE and get your SESSION_ID.">
<style>
*{box-sizing:border-box}body{margin:0;font-family:system-ui,sans-serif;background:#0B1C2D;color:#fff;min-height:100vh;display:flex;justify-content:center;padding:24px 16px}
.card{width:100%;max-width:480px;background:rgba(255,255,255,.06);border:1px solid rgba(0,191,255,.35);border-radius:20px;padding:28px 24px;height:fit-content}
h1{font-size:26px;margin:0 0 4px}h1 span{color:#00BFFF}.sub{color:#C6A85C;margin:0 0 22px;font-size:14px}
label{display:block;font-size:13px;color:#9fd8f5;margin:16px 0 6px}
select,input{width:100%;padding:14px;border-radius:12px;border:1px solid rgba(255,255,255,.25);background:#081524;color:#fff;font-size:17px}
button{width:100%;margin-top:20px;padding:15px;border:0;border-radius:12px;background:#00BFFF;color:#04121f;font-size:17px;font-weight:700;cursor:pointer}
button:disabled{opacity:.5}.ghost{background:rgba(255,255,255,.1);color:#fff}
.code{font-size:38px;font-weight:800;letter-spacing:3px;text-align:center;color:#00BFFF;margin:18px 0 6px;font-family:ui-monospace,monospace}
ol{padding-left:20px;line-height:1.65;color:#d7ecf7}textarea{width:100%;height:110px;border-radius:12px;background:#081524;color:#7fe3ff;border:1px solid rgba(0,191,255,.4);padding:10px;font-size:12px;word-break:break-all}
.msg{margin-top:14px;font-size:15px;line-height:1.5}.err{color:#ff8a8a}.ok{color:#7dffb0}.warn{color:#C6A85C;font-size:13px;line-height:1.5}
.foot{text-align:center;color:#5f7d92;font-size:12px;margin-top:24px}a{color:#00BFFF}
</style></head><body><div class="card">
<h1>Link your <span>WhatsApp bot</span></h1>
<p class="sub">ANICADE TECH — no Telegram needed</p>
<div id="step1">
<label>Choose your bot</label>
<select id="bot">${bots.map((b) => `<option value="${b.id}">${b.emoji} ${b.name}</option>`).join('')}</select>
<label>Your WhatsApp number (with country code, no +)</label>
<input id="number" inputmode="numeric" placeholder="2607XXXXXXXX" autocomplete="tel">
<button id="go">Get pairing code</button>
<p class="msg err" id="err1"></p>
</div>
<div id="step2" hidden>
<p class="msg">Your pairing code:</p><div class="code" id="code"></div>
<ol><li>Open WhatsApp on your phone</li>
<li>Settings → Linked Devices → Link a Device</li>
<li>Tap <b>Link with phone number instead</b></li>
<li>Enter the code above</li></ol>
<p class="msg" id="wait">Waiting for you to link… (code expires in 10 minutes)</p>
</div>
<div id="step3" hidden>
<p class="msg ok">✅ Linked successfully! Your SESSION_ID:</p>
<textarea id="session" readonly></textarea>
<button id="copy">Copy SESSION_ID</button>
<p class="warn">⚠️ Never share your SESSION_ID — it is full access to your WhatsApp.</p>
<p class="msg"><b>Deploy your bot (free):</b></p>
<ol id="deploy"></ol>
<button class="ghost" onclick="location.reload()">Link another number</button>
</div>
<p class="foot">© 2027 ANICADE TECH · <a href="https://anicadetech.xyz/bots">anicadetech.xyz/bots</a></p>
</div><script>
const $=id=>document.getElementById(id);let timer=null;
$('go').onclick=async()=>{
  const number=$('number').value.replace(/\\D/g,'');
  $('err1').textContent='';
  if(number.length<9||number.length>15){$('err1').textContent='Enter your full number with country code, e.g. 2607XXXXXXXX';return}
  $('go').disabled=true;$('go').textContent='Generating code…';
  try{
    const r=await fetch('/api/pair',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({bot:$('bot').value,number})});
    const d=await r.json();
    if(!r.ok)throw new Error(d.error||'Could not get a pairing code. Try again.');
    $('code').textContent=d.code;$('step1').hidden=true;$('step2').hidden=false;
    timer=setInterval(async()=>{
      try{const s=await(await fetch('/api/status?id='+d.id)).json();
        if(s.status==='done'){clearInterval(timer);
          $('session').value=s.sessionId;
          $('deploy').innerHTML=s.steps.map(x=>'<li>'+x+'</li>').join('');
          $('step2').hidden=true;$('step3').hidden=false;}
        else if(s.status==='failed'){clearInterval(timer);
          $('wait').innerHTML='<span class="err">Linking failed or expired.</span> <a href="#" onclick="location.reload();return false">Try again</a>';}
      }catch(e){}
    },3000);
  }catch(e){$('err1').textContent=e.message;$('go').disabled=false;$('go').textContent='Get pairing code'}
};
$('copy').onclick=async()=>{try{await navigator.clipboard.writeText($('session').value);$('copy').textContent='Copied ✅'}catch(e){$('session').select();document.execCommand('copy');$('copy').textContent='Copied ✅'}};
</script></body></html>`;

function deploySteps(bot) {
  const env = bot.deployEnv.map((e) =>
    e === 'SESSION_ID' ? 'SESSION_ID = the SESSION_ID you copied above'
      : e === 'OWNER_NUMBER' ? 'OWNER_NUMBER = your WhatsApp number with country code'
        : e).join('<br>');
  return [
    'Create a free server at <a href="https://rl.katabump.fr/497e26" target="_blank" rel="noopener">KataBump</a> (Node.js).',
    `Set the GitHub repo to <a href="${bot.repo}" target="_blank" rel="noopener">${bot.repo.replace('https://github.com/', '')}</a> and start command <b>npm start</b>.`,
    `Add environment variables:<br>${env}`,
    'Start/restart the server.',
    bot.afterDeploy,
  ];
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const ip = req.headers['cf-connecting-ip'] || req.socket.remoteAddress || '?';
  if (req.method === 'GET' && url.pathname === '/') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    return res.end(PAGE);
  }
  if (req.method === 'GET' && url.pathname === '/health') return json(res, 200, { ok: true, bots: bots.map((b) => b.id) });
  if (req.method === 'POST' && url.pathname === '/api/pair') {
    if (rateLimited(ip)) return json(res, 429, { error: 'Too many attempts. Wait a few minutes and try again.' });
    let body = '';
    req.on('data', (c) => { body += c; if (body.length > 4096) req.destroy(); });
    req.on('end', async () => {
      try {
        const { bot: botId, number: raw } = JSON.parse(body || '{}');
        const bot = bots.find((b) => b.id === botId) || bots[0];
        const number = String(raw || '').replace(/\D/g, '');
        if (number.length < 9 || number.length > 15) return json(res, 400, { error: 'Enter your full number with country code.' });
        const { code, done, cancel } = await startPairing({ bot, number, via: 'the linking website' });
        const id = crypto.randomBytes(24).toString('hex');
        const job = { status: 'pending', bot, expires: Date.now() + 12 * 60 * 1000 };
        jobs.set(id, job);
        done.then(({ sessionId }) => { job.status = 'done'; job.sessionId = sessionId; })
          .catch(() => { if (job.status === 'pending') job.status = 'failed'; });
        job.cancel = cancel;
        console.log(`[WEB] pairing started bot=${bot.id} number=…${number.slice(-3)}`);
        json(res, 200, { id, code });
      } catch (e) {
        console.error('[WEB] pair failed:', e.message);
        json(res, 502, { error: 'Could not get a pairing code. Check the number and try again.' });
      }
    });
    return;
  }
  if (req.method === 'GET' && url.pathname === '/api/status') {
    const job = jobs.get(url.searchParams.get('id') || '');
    if (!job) return json(res, 404, { status: 'failed' });
    if (job.status === 'done') {
      const out = { status: 'done', sessionId: job.sessionId, steps: deploySteps(job.bot) };
      jobs.delete(url.searchParams.get('id')); // shown once, then wiped
      return json(res, 200, out);
    }
    return json(res, 200, { status: job.status });
  }
  json(res, 404, { error: 'not found' });
});

server.listen(PORT, () => console.log(`[WEB] ANICADE linking site on :${PORT} — bots: ${bots.map((b) => b.name).join(', ')}`));
