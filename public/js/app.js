// Raahi web build. Left column: simulated platform apps that post notifications
// and offer screens. Middle: Raahi, which reads those apps as text, decides,
// speaks, listens, and (with voice accept on) taps Accept in the platform app.
import { evaluateOffer, earningsSummary, incentiveStatus, bestZone, reconcilePayout, disputeText, fmtClock, activeSurges, DEFAULT_CONFIG } from './engine.js';
import { parseNotification } from './monitor.js';
import { zoneById } from './zones.js';
import { parseCommand } from './commands.js';
import { offerLine, earningsLine, bonusLine, zoneLine, LINES, reasonLine, verdictWord } from './lines.js';
import { IncidentRecord, verifyRecord } from './record.js';
import { Listener, Speaker, cue, recognitionSupported } from './voice.js';
import { initialState, SCRIPT, PLATFORMS, yesterdayStatement } from './shift.js';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const params = new URLSearchParams(location.search);

const state = initialState();
const ui = {
  lang: params.get('lang') === 'hi' ? 'hi' : 'en',
  voiceAccept: params.get('voiceAccept') === '1',
  autoListen: params.get('autoListen') !== '0', // mic opens by itself after Raahi speaks
  step: 0,
  offer: null,       // { ev (evaluation), parsed, timer, left, status }
  lastSaid: '',
  mode: null,        // 'accident' while waiting for the rider's account
  incidents: [],     // IncidentRecord
  payouts: [],       // reconciliation results
};

// ---------- speech out (queued) ----------
const speaker = new Speaker({});
speaker.muted = params.get('mute') === '1';
const spoken = [];
let speakQueue = Promise.resolve();
let pendingLines = 0;
function say(text) {
  ui.lastSaid = text;
  spoken.push({ t: Date.now(), text, lang: ui.lang });
  addTalk('raahi', text);
  pendingLines += 1;
  stopAutoListen();
  speakQueue = speakQueue
    .then(() => speaker.say(text, ui.lang === 'hi' ? 'hi-IN' : 'en-IN'))
    .catch(() => {})
    .finally(() => {
      pendingLines -= 1;
      // Hands on the handlebar: once Raahi stops talking, the mic opens by itself.
      if (pendingLines === 0) autoListen();
    });
  return speakQueue;
}
const L = () => LINES[ui.lang];

// ---------- conversation pane ----------
function addTalk(who, text) {
  const li = document.createElement('li');
  li.className = who;
  li.textContent = text;
  const talk = $('#talk');
  talk.append(li);
  while (talk.children.length > 6) talk.firstChild.remove();
  talk.scrollTop = talk.scrollHeight;
}

// ---------- platform simulator ----------
function postNotification(platform, text) {
  const li = document.createElement('li');
  li.className = 'notif';
  li.dataset.platform = platform;
  const p = PLATFORMS[platform];
  li.innerHTML = `<div class="app"><span class="badge" style="background:${p.color}">${p.short}</span><b>${esc(platform)}</b><span>· now</span></div><p class="ntext">${esc(text)}</p>`;
  $('#notifs').prepend(li);
  // Raahi reads the notification the way Android's NotificationListenerService hands it over: plain text.
  readNotification(li);
}

function showOfferScreen(parsed, step) {
  const p = PLATFORMS[parsed.platform];
  const box = $('#offer');
  box.className = 'offer';
  box.dataset.orderId = parsed.orderId;
  delete box.dataset.by;
  box.innerHTML = `
    <div class="ohead" style="background:${p.color}"><span>${esc(parsed.platform)} · New order</span><span class="ring" id="ring">${parsed.expiresIn}s</span></div>
    <div class="bar"><i id="obar" style="width:100%;background:${p.color}"></i></div>
    <div class="obody">
      <div class="opay">₹${parsed.pay}</div>
      <div class="orow"><span>Pickup</span><span>${esc(step.restaurant || '')} · ${parsed.pickupKm} km</span></div>
      <div class="orow"><span>Drop</span><span>${esc(parsed.dropText)} · ${parsed.dropKm} km</span></div>
      <div class="orow"><span>Order</span><span>#${esc(parsed.orderId)}</span></div>
    </div>
    <div class="obtns"><button class="reject" id="oreject">Reject</button><button class="accept" id="oaccept" style="background:${p.color}">Accept</button></div>
    <div class="tapnote" id="tapnote">Tapped by Raahi (accessibility service), on the rider's voice command</div>`;
  $('#oaccept').addEventListener('click', () => platformAccepted(parsed.orderId, box.dataset.by === 'raahi'));
  $('#oreject').addEventListener('click', () => platformRejected(parsed.orderId));
}

function closeOfferScreen(cls = 'hidden') {
  const box = $('#offer');
  if (cls === 'hidden') { box.className = 'offer hidden'; box.innerHTML = ''; delete box.dataset.orderId; delete box.dataset.by; }
  else box.classList.add(cls);
}

function platformAccepted(orderId, byRaahi) {
  const o = ui.offer;
  if (!o || o.parsed.orderId !== orderId || o.status !== 'open') return;
  o.status = 'accepted';
  clearInterval(o.timer);
  state.orders.push({
    platform: o.parsed.platform, orderId, status: 'accepted', day: state.day, pay: o.ev.pay,
    km: o.ev.tripKm, dropZone: o.parsed.dropZone, acceptedAt: state.clock,
  });
  $('#ring').textContent = 'Accepted';
  setTimeout(() => { if ($('#offer').dataset.orderId === orderId) closeOfferScreen(); }, 1600);
  setVerdictState(byRaahi ? 'Accepted by voice' : 'Accepted');
  if (!byRaahi) say(L().acceptedSelf(o.parsed.platform));
  log('accept', `${o.parsed.platform} #${orderId} accepted${byRaahi ? ' by Raahi (voice)' : ' by the rider'}`);
  render();
}

function platformRejected(orderId) {
  const o = ui.offer;
  if (!o || o.parsed.orderId !== orderId || o.status !== 'open') return;
  o.status = 'rejected';
  clearInterval(o.timer);
  closeOfferScreen();
  setVerdictState('Skipped');
}

/** The accessibility service: find the Accept button on the platform's offer screen and tap it. */
function tapAccept() {
  const btn = $('#oaccept');
  if (!btn) return false;
  $('#offer').dataset.by = 'raahi';
  btn.classList.add('tap');
  $('#tapnote')?.classList.add('on');
  setTimeout(() => btn.click(), 450);
  return true;
}

// ---------- read mode ----------
function readNotification(li) {
  const platform = li.dataset.platform;
  const text = $('.ntext', li).textContent;
  const raw = `${platform} · ${text}`;
  const parsed = parseNotification(raw);
  feed(raw, parsed);
  if (!parsed) return;
  const r = document.createElement('div');
  r.className = 'readby';
  r.textContent = 'Read by Raahi';
  li.append(r);
  handleEvent(parsed);
}

function feed(raw, parsed) {
  const li = document.createElement('li');
  const shown = parsed ? Object.fromEntries(Object.entries(parsed).filter(([k]) => k !== 'raw')) : null;
  li.innerHTML = `<div class="src">${fmtClock(state.clock)} · notification</div><div class="raw">${esc(raw)}</div>${shown ? `<code>${esc(JSON.stringify(shown))}</code>` : '<code>ignored</code>'}`;
  $('#feed').prepend(li);
}

function log(kind, text) {
  const li = document.createElement('li');
  li.innerHTML = `<div class="src">${fmtClock(state.clock)} · ${esc(kind)}</div><div>${esc(text)}</div>`;
  $('#feed').prepend(li);
}

function handleEvent(ev) {
  switch (ev.type) {
    case 'incentive': {
      state.incentives[ev.platform] = { remaining: ev.remaining, deadline: ev.deadline, bonus: ev.bonus };
      const st = incentiveStatus(state).find((b) => b.platform === ev.platform);
      say(L().incentive(st));
      break;
    }
    case 'surge':
      state.surges.push({ platform: ev.platform, zone: ev.zone, extra: ev.extra, until: ev.until });
      say(L().surge(ev));
      break;
    case 'offer':
      onOffer(ev);
      break;
    case 'delivered': {
      const o = state.orders.find((x) => x.orderId === ev.orderId);
      if (o) {
        o.status = 'delivered';
        o.earned = ev.amount;
        o.deliveredAt = state.clock;
        if (o.dropZone) state.zone = o.dropZone;
      } else {
        state.orders.push({ platform: ev.platform, orderId: ev.orderId, status: 'delivered', earned: ev.amount, km: 3, deliveredAt: state.clock, day: state.day });
      }
      say(L().delivered(ev.platform, ev.amount));
      const inc = state.incentives[ev.platform];
      if (inc && inc.remaining > 0) {
        inc.remaining -= 1;
        if (inc.remaining === 0) {
          state.bonusesEarned.push({ platform: ev.platform, amount: inc.bonus, day: state.day });
          say(L().bonusDone(ev.platform, inc.bonus));
        }
      }
      setVerdictIdle();
      break;
    }
    case 'payout':
      onPayout(ev);
      break;
    default:
  }
  render();
}

function onOffer(parsed) {
  const ev = evaluateOffer(parsed, state);
  ui.offer = { parsed, ev, status: 'open', left: parsed.expiresIn };
  showVerdict(ev);
  showMath(ev);
  say(offerLine(ev, ui.lang, { voiceAccept: ui.voiceAccept }));
  ui.offer.timer = setInterval(() => {
    const o = ui.offer;
    if (!o || o.status !== 'open' || params.get('noexpire') === '1') return;
    o.left -= 1;
    const ring = $('#ring');
    if (ring) ring.textContent = `${o.left}s`;
    const bar = $('#obar');
    if (bar) bar.style.width = `${(o.left / o.parsed.expiresIn) * 100}%`;
    if (o.left <= 0) {
      clearInterval(o.timer);
      o.status = 'expired';
      closeOfferScreen();
      setVerdictState('Expired');
      if (params.get('noexpire') !== '1') say(L().expired(o.parsed.platform));
    }
  }, 1000);
}

function onPayout(ev) {
  const stmt = yesterdayStatement(state);
  const rec = reconcilePayout(state, ev.platform, '29 Nov', stmt.paidIds);
  rec.amount = ev.amount;
  rec.dispute = disputeText(rec, state.rider);
  ui.payouts.unshift(rec);
  log('statement', `Read ${ev.platform} settlement screen: ${rec.paid} orders paid, ${rec.recorded} in Raahi's record`);
  if (rec.missing.length) {
    say(L().payoutShort(rec));
    showAlert(ui.lang === 'hi' ? 'पेआउट कम' : 'Payout short', `₹${rec.shortBy} missing · ${rec.missing.length} orders · complaint ready in Record`, 'skip');
  } else say(L().payoutOk(ev.platform));
}

// ---------- verdict card ----------
function showVerdict(ev) {
  const lang = ui.lang;
  const p = PLATFORMS[ev.offer.platform];
  const el = $('#verdict');
  el.className = `verdict ${ev.verdict}`;
  const reasons = ev.reasons.map((r) => reasonLine(r, lang)).filter(Boolean);
  el.innerHTML = `
    <div class="vtop"><span><i class="dot" style="background:${p.color}"></i> ${esc(ev.offer.platform)} · ₹${ev.pay} · ${esc(zoneById(ev.offer.dropZone)?.name || ev.offer.dropText)}</span><span class="state" id="vstate">Open</span></div>
    <div class="vword">${esc(verdictWord(ev.verdict, lang))}</div>
    <div class="vnums"><span><b>₹${ev.perHour}</b>/hr</span><span><b>₹${ev.net}</b> net</span><span><b>${ev.totalKm}</b> km</span><span><b>${ev.minutes}</b> min</span></div>
    ${reasons.length ? `<ul class="vreasons">${reasons.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>` : `<div class="vsub">${ev.perHour >= (state.config.targetPerHour ?? DEFAULT_CONFIG.targetPerHour) ? 'Above' : 'Below'} your ₹${state.config.targetPerHour ?? DEFAULT_CONFIG.targetPerHour}/hr target.</div>`}`;
}
function setVerdictState(text) { const s = $('#vstate'); if (s) s.textContent = text; }
function setVerdictIdle() {
  const el = $('#verdict');
  el.className = 'verdict idle';
  el.innerHTML = `<div class="vword">${ui.lang === 'hi' ? 'अगले ऑर्डर का इंतज़ार' : 'Waiting for orders'}</div><div class="vsub">${ui.lang === 'hi' ? 'हर ऑर्डर पर राही बताएगा: लो या छोड़ो।' : 'Raahi announces every offer with take or skip.'}</div>`;
}
function showAlert(title, sub, cls = 'alert') {
  const el = $('#verdict');
  el.className = `verdict ${cls === 'skip' ? 'skip' : 'alert'}`;
  el.innerHTML = `<div class="vword">${esc(title)}</div><div class="vsub">${esc(sub)}</div>`;
}

function showMath(ev) {
  const cfg = { ...DEFAULT_CONFIG, ...state.config };
  const rows = [
    ['Offer pay' + (ev.reasons.some((r) => r.code === 'surge') ? ' (with surge)' : ''), `₹${ev.pay}`],
    [`Trip: pickup ${ev.offer.pickupKm} + drop ${ev.offer.dropKm} km`, `${ev.tripKm} km`],
    ['Empty ride back to a busy zone', ev.returnKm ? `${ev.returnKm} km` : '—'],
    [`Fuel at ₹${cfg.fuelPerKm}/km`, `− ₹${ev.fuel}`],
    ['Share of reachable bonus', ev.bonusShare ? `+ ₹${ev.bonusShare}` : '—'],
    [`Time incl. ${cfg.pickupWaitMin} min wait + ${cfg.handoverMin} min handover`, `${ev.minutes} min`],
  ];
  $('#math').innerHTML = `
    <div class="mhead"><b>${esc(ev.offer.platform)} #${esc(ev.offer.orderId)}</b><span>target ₹${cfg.targetPerHour}/hr</span></div>
    <table>${rows.map(([a, b]) => `<tr><td>${esc(a)}</td><td>${esc(b)}</td></tr>`).join('')}
    <tr class="total"><td>Net ₹${ev.net} over ${ev.minutes} min</td><td class="${ev.verdict === 'take' ? 'ok' : ev.verdict === 'skip' ? 'bad' : ''}">₹${ev.perHour}/hr · ${ev.verdict.toUpperCase()}</td></tr></table>`;
}

// ---------- rider commands ----------
async function heard(text) {
  if (!text) return;
  addTalk('rider', text);
  $('#heard').textContent = '';
  if (ui.mode === 'accident') return accidentAccount(text);
  const { intent } = parseCommand(text);
  cue.command();
  switch (intent) {
    case 'accept': {
      const o = ui.offer;
      if (!o || o.status !== 'open') return say(L().noOffer);
      if (!ui.voiceAccept) return say(L().voiceAcceptOff);
      tapAccept();
      return say(L().accepted(o.parsed.platform));
    }
    case 'skip': {
      const o = ui.offer;
      if (!o || o.status !== 'open') return say(L().noOffer);
      platformRejected(o.parsed.orderId);
      return say(L().skipped);
    }
    case 'earnings': {
      const s = earningsSummary(state);
      setTab('ride');
      return say(earningsLine(s, ui.lang));
    }
    case 'bonus':
      return say(bonusLine(incentiveStatus(state), ui.lang));
    case 'zone': {
      const z = bestZone(state);
      log('zone', `best: ${z.best.zone} (demand ${z.best.demand}, ${z.best.km} km${z.best.surge ? `, surge +₹${z.best.surge.extra}` : ''})`);
      return say(zoneLine(z, ui.lang));
    }
    case 'accident':
      return startAccident();
    case 'payout': {
      const rec = ui.payouts[0];
      if (!rec) return say(L().noPayout);
      setTab('record');
      return say(rec.missing.length ? L().payoutShort(rec) : L().payoutOk(rec.platform));
    }
    case 'repeat':
      return ui.lastSaid ? say(ui.lastSaid) : null;
    default:
      return say(L().unknown);
  }
}

// ---------- accident mode ----------
async function startAccident() {
  ui.mode = 'accident';
  cue.error();
  const zone = zoneById(state.zone);
  const active = state.orders.filter((o) => o.status === 'accepted').map((o) => `${o.platform} #${o.orderId}`);
  const rec = await new IncidentRecord().open({
    rider: state.rider.name, phone: state.rider.phone, vehicle: state.rider.vehicle, startedAt: new Date().toISOString(),
  });
  ui.currentIncident = rec;
  await rec.add({ kind: 'incident-start', shiftClock: fmtClock(state.clock), place: zone?.name, gridKm: zone ? [zone.x, zone.y] : null, activeOrders: active, platformsOpen: Object.keys(PLATFORMS) });
  showAlert(ui.lang === 'hi' ? 'एक्सीडेंट रिकॉर्ड चालू' : 'Accident recording', ui.lang === 'hi' ? 'बोलिए क्या हुआ। सब समय और जगह के साथ सील होगा।' : 'Speak. Everything is sealed with time and place.');
  say(L().accidentAsk);
}

async function accidentAccount(text) {
  ui.mode = null;
  const rec = ui.currentIncident;
  const zone = zoneById(state.zone);
  await rec.add({ kind: 'rider-account', words: text, language: ui.lang });
  const alert = `Raahi alert: ${state.rider.name} reported an accident at ${fmtClock(state.clock)} near ${zone?.name}, Chennai. Said: "${text}". Call ${state.rider.phone}.`;
  await rec.add({ kind: 'contact-alert', to: state.rider.emergency, text: alert });
  const claim = [
    `Insurer: ${state.rider.insurer}`,
    `Insured: ${state.rider.name}, ${state.rider.vehicle}`,
    `When: 30 Nov 2026, ${fmtClock(state.clock)}  ·  Where: near ${zone?.name}, Chennai`,
    `Working at the time: yes. Platform apps open: ${Object.keys(PLATFORMS).join(', ')}`,
    `Rider's account: "${text}"`,
    `Evidence: Raahi incident record, sealed (hash chain).`,
  ].join('\n');
  await rec.add({ kind: 'claim-draft', text: claim });
  ui.incidents.unshift({ rec, alert, claim, verified: null });
  say(L().accidentDone(state.rider.emergency.name.split(' ')[0]));
  showAlert(ui.lang === 'hi' ? 'सील हो गया' : 'Record sealed', `${rec.entries.length} entries · ${rec.head.slice(0, 16)}… · contact alerted · claim ready`);
  render();
}

// ---------- rendering ----------
function money(n) { return `₹${Number(n).toLocaleString('en-IN')}`; }

function render() {
  const c = fmtClock(state.clock);
  $('#clock').textContent = c;
  $('#simclock').textContent = c.replace(/ (AM|PM)/, '');
  $('#raahiclock').textContent = c.replace(/ (AM|PM)/, '');
  $('#where').textContent = `${zoneById(state.zone)?.name}, Chennai`;
  const s = earningsSummary(state);
  $('#tNet').textContent = money(s.net);
  $('#tOrders').textContent = s.orders;
  $('#tRate').textContent = money(s.perHour);

  $('#bonuses').innerHTML = incentiveStatus(state).map((b) => {
    const p = PLATFORMS[b.platform];
    const start = b.remaining + doneCount(b.platform);
    const pct = start ? ((start - b.remaining) / start) * 100 : 0;
    return `<div class="bonus"><div class="brow"><span><i class="dot" style="background:${p.color}"></i> ${esc(b.platform)} bonus ₹${b.bonus}</span><span class="${b.done || b.reachable ? 'ok' : 'no'}">${b.done ? 'done' : `${b.remaining} left · by ${fmtClock(b.deadline)} · ${b.reachable ? 'reachable' : 'out of reach'}`}</span></div><div class="track"><i style="width:${pct}%;background:${p.color}"></i></div></div>`;
  }).join('') + activeSurges(state).map((sg) => `<div class="bonus"><div class="brow"><span><i class="dot" style="background:${PLATFORMS[sg.platform].color}"></i> ${esc(sg.platform)} surge +₹${sg.extra}</span><span>${esc(zoneById(sg.zone)?.name)} · till ${fmtClock(sg.until)}</span></div></div>`).join('');

  renderEarnings(s);
  renderRecords();
  const next = SCRIPT[ui.step];
  $('#nextlabel').textContent = next ? `Next: ${next.platform} · ${next.text.replace('{amount}', '…').slice(0, 44)}…` : 'Shift script finished';
  $('#next').disabled = !next;
}

const bonusStart = {};
function doneCount(platform) {
  return state.orders.filter((o) => o.platform === platform && o.status === 'delivered' && o.day === state.day && o.deliveredAt >= (bonusStart[platform] ?? Infinity)).length;
}

function renderEarnings(s) {
  const today = state.orders.filter((o) => o.day === state.day && o.status === 'delivered').sort((a, b) => b.deliveredAt - a.deliveredAt);
  $('#earn').innerHTML = `
    <div class="card"><h4>Today, all apps</h4><div class="kv">
      <span>Orders</span><span>${s.orders}</span>
      ${Object.entries(s.byPlatform).map(([p, v]) => `<span><i class="dot" style="background:${PLATFORMS[p].color}"></i> ${esc(p)} (${v.orders})</span><span>${money(v.earned)}</span>`).join('')}
      ${s.bonuses ? `<span>Bonuses</span><span>${money(s.bonuses)}</span>` : ''}
      <span>Fuel</span><span>− ${money(s.fuel)}</span>
      <span class="big">In hand</span><span class="big">${money(s.net)}</span>
      <span>Hours on shift</span><span>${s.hours}</span>
      <span>Per hour after fuel</span><span>${money(s.perHour)}</span></div></div>
    <div class="card"><h4>Raahi's record of every delivery</h4><ul class="list">${today.map((o) => `<li><span>${fmtClock(o.deliveredAt)} · ${esc(o.platform)} #${esc(o.orderId)}</span><b>${money(o.earned)}</b></li>`).join('')}</ul></div>`;
}

function renderRecords() {
  const inc = ui.incidents.map((it, i) => `
    <div class="card"><h4>Accident record · sealed</h4>
      <ol class="chain">${it.rec.entries.map((e) => `<li>${esc(entryLabel(e))}<small>#${e.seq} ${e.hash.slice(0, 24)}…</small></li>`).join('')}</ol>
      <div class="hash">Seal: ${esc(it.rec.head)}</div>
      ${it.verified ? `<p class="${it.verified.ok ? 'ok' : 'bad'}">${it.verified.ok ? `✓ Verified: ${it.verified.checked} entries, chain intact` : `✗ ${esc(it.verified.reason)}`}</p>` : ''}
      <pre class="draft">${esc(it.alert)}</pre>
      <pre class="draft">${esc(it.claim)}</pre>
      <div class="btnrow"><button class="btn" data-verify="${i}">Verify</button><button class="btn warn" data-tamper="${i}">Tamper test</button><button class="btn" data-export="${i}">Export JSON</button></div>
    </div>`).join('');
  const pay = ui.payouts.map((r) => `
    <div class="card"><h4>${esc(r.platform)} payout for ${esc(r.day)} · ${money(r.amount)}</h4>
      <div class="kv"><span>Orders in Raahi's record</span><span>${r.recorded}</span><span>Orders paid</span><span>${r.paid}</span><span class="big bad">Short</span><span class="big bad">${money(r.shortBy)}</span></div>
      <ul class="list" style="margin-top:8px">${r.missing.map((o) => `<li class="miss"><span>#${esc(o.orderId)} delivered ${fmtClock(o.deliveredAt)}</span><b>${money(o.earned)}</b></li>`).join('')}</ul>
      <pre class="draft">${esc(r.dispute)}</pre>
      <div class="btnrow"><button class="btn" data-copy>Copy complaint</button></div>
    </div>`).join('');
  $('#records').innerHTML = inc + pay || '<p class="empty">Accident records and payout checks appear here. Say "accident hua" or "payout kam aaya".</p>';
}

function entryLabel(e) {
  switch (e.kind) {
    case 'incident-start': return `${e.shiftClock} · ${e.place} · active: ${e.activeOrders.join(', ') || 'none'}`;
    case 'rider-account': return `Rider: "${e.words}"`;
    case 'contact-alert': return `Alert to ${e.to.name}`;
    case 'claim-draft': return 'Insurance claim drafted';
    default: return e.kind;
  }
}

$('#records').addEventListener('click', async (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.verify != null) {
    const it = ui.incidents[+b.dataset.verify];
    it.verified = await verifyRecord(it.rec.toJSON());
  } else if (b.dataset.tamper != null) {
    const it = ui.incidents[+b.dataset.tamper];
    const copy = JSON.parse(JSON.stringify(it.rec.toJSON()));
    const acc = copy.entries.find((x) => x.kind === 'rider-account');
    if (acc) acc.words = 'I was riding fast and jumped the signal.';
    it.verified = await verifyRecord(copy);
  } else if (b.dataset.export != null) {
    const it = ui.incidents[+b.dataset.export];
    const blob = new Blob([JSON.stringify(it.rec.toJSON(), null, 2)], { type: 'application/json' });
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: 'raahi-incident.json' });
    a.click();
  } else if (b.dataset.copy != null) {
    navigator.clipboard?.writeText(ui.payouts[0]?.dispute || '');
    b.textContent = 'Copied';
  }
  renderRecords();
});

// ---------- shift driver ----------
function nextEvent() {
  const step = SCRIPT[ui.step];
  if (!step) return;
  ui.step += 1;
  state.clock = step.at;
  state.surges = activeSurges(state);
  let text = step.text;
  if (step.statement) text = text.replace('{amount}', yesterdayStatement(state).amount.toLocaleString('en-IN'));
  if (/Bonus:/.test(text)) bonusStart[step.platform] = state.clock;
  if (step.kind === 'offer') {
    const parsed = parseNotification(`${step.platform} · ${text}`);
    showOfferScreen(parsed, step);
  }
  postNotification(step.platform, text);
  render();
}

// ---------- tabs, language, settings ----------
function setTab(name) {
  $$('.tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === name));
  $$('.pane').forEach((p) => p.classList.toggle('on', p.dataset.pane === name));
}
$$('.tabs button').forEach((b) => b.addEventListener('click', () => setTab(b.dataset.tab)));

const CHIPS = {
  en: ['take it', 'skip', 'how much today?', 'bonus?', 'where should I go?', 'accident', 'payout short'],
  hi: ['ले लो', 'छोड़ दो', 'आज कितना हुआ', 'बोनस कितना दूर', 'कहाँ जाऊँ', 'एक्सीडेंट हुआ', 'पेआउट कम आया'],
};
function setLang(lang) {
  ui.lang = lang;
  $$('.seg button').forEach((b) => b.classList.toggle('on', b.dataset.lang === lang));
  document.documentElement.lang = lang;
  $('#chips').innerHTML = CHIPS[lang].map((c) => `<button type="button">${esc(c)}</button>`).join('');
  listener?.setLang(lang === 'hi' ? 'hi-IN' : 'en-IN');
  if (ui.offer?.status === 'open') showVerdict(ui.offer.ev); else if ($('#verdict').classList.contains('idle')) setVerdictIdle();
}
$$('.seg button').forEach((b) => b.addEventListener('click', () => setLang(b.dataset.lang)));
$('#chips').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) heard(b.textContent); });
$('#sayform').addEventListener('submit', (e) => { e.preventDefault(); const v = $('#say').value.trim(); $('#say').value = ''; heard(v); });
$('#next').addEventListener('click', nextEvent);
function setView(view) {
  document.body.dataset.view = view;
  $$('.views button').forEach((x) => x.classList.toggle('on', x.dataset.view === view));
}
$$('.views button').forEach((b) => b.addEventListener('click', () => setView(b.dataset.view)));

$('#autoListen').checked = ui.autoListen;
$('#autoListen').addEventListener('change', (e) => { ui.autoListen = e.target.checked; if (!ui.autoListen) stopAutoListen(); });
$('#voiceAccept').checked = ui.voiceAccept;
$('#voiceAccept').addEventListener('change', (e) => { ui.voiceAccept = e.target.checked; });
$('#fuelPerKm').addEventListener('change', (e) => { state.config.fuelPerKm = Number(e.target.value) || DEFAULT_CONFIG.fuelPerKm; render(); });
$('#targetPerHour').addEventListener('change', (e) => { state.config.targetPerHour = Number(e.target.value) || DEFAULT_CONFIG.targetPerHour; });
$('#emergency').addEventListener('change', (e) => {
  const [name, phone] = e.target.value.split('·').map((x) => x.trim());
  state.rider.emergency = { name: name || 'Contact', phone: phone || '' };
});

// ---------- push to talk ----------
let listener = null;
const micbtn = $('#micbtn');
if (recognitionSupported) {
  listener = new Listener({
    lang: ui.lang === 'hi' ? 'hi-IN' : 'en-IN',
    onInterim: (t) => {
      $('#heard').textContent = t ? `“${t}”` : '';
      if (t) armAutoClose(); // the rider is talking: keep the mic open
    },
    onFinal: (t) => { stopAutoListen(); listener.stop(); heard(t); },
    onState: (s) => micbtn.classList.toggle('live', s === 'listening'),
    onError: (err) => {
      stopAutoListen();
      micbtn.classList.remove('live');
      if (err === 'not-allowed' || err === 'service-not-allowed') { ui.autoListen = false; $('#autoListen').checked = false; }
      $('#heard').textContent = `Mic: ${err}. Tap the mic or type instead.`;
    },
  });
}

// After Raahi speaks, listen for a few seconds without any tap. Closes on its own if the rider stays quiet.
const AUTO_LISTEN_MS = 8000;
let autoTimer = null;
function armAutoClose() {
  clearTimeout(autoTimer);
  autoTimer = setTimeout(() => {
    if (listener?.wanted) listener.stop();
    $('#heard').textContent = '';
  }, AUTO_LISTEN_MS);
}
function stopAutoListen() { clearTimeout(autoTimer); autoTimer = null; }
function autoListen() {
  if (!ui.autoListen || !listener || speaker.muted || listener.wanted) return;
  cue.listenOn();
  listener.start();
  $('#heard').textContent = ui.lang === 'hi' ? 'सुन रहा हूँ…' : 'Listening…';
  armAutoClose();
}

micbtn.addEventListener('click', () => {
  if (!listener) { $('#heard').textContent = 'Voice input needs Chrome or Edge. Type what the rider says instead.'; return; }
  stopAutoListen();
  if (micbtn.classList.contains('live')) { listener.stop(); cue.listenOff(); return; }
  speaker.stop();
  cue.listenOn();
  listener.start();
});
// Headset / keyboard push-to-talk: Space when not typing.
document.addEventListener('keydown', (e) => {
  if (e.code === 'Space' && !/INPUT|TEXTAREA|BUTTON/.test(document.activeElement.tagName)) { e.preventDefault(); micbtn.click(); }
});

// On a phone, the platform offer pops over Raahi like a heads-up notification.
const mobile = matchMedia('(max-width: 820px)');
function placeOffer() {
  const box = $('#offer');
  if (mobile.matches) document.body.append(box);
  else $('.simphone').insertBefore(box, $('.shade'));
}
mobile.addEventListener('change', placeOffer);
placeOffer();

setLang(ui.lang);
render();
addTalk('raahi', L().hello);

// Hooks for tests and the scripted demo recording.
window.raahi = { state, ui, next: nextEvent, heard, spoken, setLang, setTab, setView, tapAccept };
