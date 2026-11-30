import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateOffer, earningsSummary, incentiveStatus, bestZone, reconcilePayout, disputeText, returnLeg } from '../public/js/engine.js';
import { parseNotification } from '../public/js/monitor.js';
import { parseCommand } from '../public/js/commands.js';
import { initialState, yesterdayStatement } from '../public/js/shift.js';
import { offerLine } from '../public/js/lines.js';

const offer = (text) => parseNotification(text);

test('parses offer, delivered, incentive, surge and payout notifications', () => {
  const o = offer('FeastGo · New order ₹38 · Pickup 1.1 km · Drop 4.8 km · Velachery · Accept in 25s · #FG-20931');
  assert.deepEqual([o.type, o.platform, o.pay, o.pickupKm, o.dropKm, o.dropZone, o.expiresIn, o.orderId], ['offer', 'FeastGo', 38, 1.1, 4.8, 'velachery', 25, 'FG-20931']);
  assert.equal(offer('SwiftCart · Delivered #SC-88120 · You earned ₹46').amount, 46);
  const inc = offer('SwiftCart · Bonus: 4 more orders by 3:00 PM to earn ₹250');
  assert.deepEqual([inc.remaining, inc.deadline, inc.bonus], [4, 900, 250]);
  const s = offer('FeastGo · Surge +₹20/order in Adyar until 2:00 PM');
  assert.deepEqual([s.extra, s.zone, s.until], [20, 'adyar', 840]);
  assert.equal(offer('FeastGo · Weekly payout ₹6,120 credited for 29 Nov').amount, 6120);
  assert.equal(parseNotification('FeastGo · Rate your last order'), null);
  assert.equal(parseNotification(''), null);
});

test('skips a low-pay drop into a quiet zone because of the empty ride back', () => {
  const st = initialState();
  const ev = evaluateOffer(offer('FeastGo · New order ₹38 · Pickup 1.1 km · Drop 4.8 km · Velachery · Accept in 25s · #FG-1'), st);
  assert.equal(ev.verdict, 'skip');
  assert.ok(ev.returnKm > 0);
  assert.ok(ev.reasons.some((r) => r.code === 'empty-return'));
});

test('a reachable bonus turns a short order into a take', () => {
  const st = initialState();
  st.incentives.SwiftCart = { remaining: 4, deadline: 900, bonus: 250 };
  const ev = evaluateOffer(offer('SwiftCart · New order ₹46 · Pickup 0.6 km · Drop 2.6 km · T Nagar · Accept in 25s · #SC-1'), st);
  assert.equal(ev.verdict, 'take');
  assert.equal(ev.bonusShare, 63);
  delete st.incentives.SwiftCart;
  assert.notEqual(evaluateOffer(ev.offer, st).verdict, 'take');
});

test('a bonus that cannot be reached in time is flagged and not counted', () => {
  const st = initialState();
  st.incentives.SwiftCart = { remaining: 12, deadline: st.clock + 60, bonus: 300 };
  const [b] = incentiveStatus(st);
  assert.equal(b.reachable, false);
  const ev = evaluateOffer(offer('SwiftCart · New order ₹46 · Pickup 0.6 km · Drop 2.6 km · T Nagar · Accept in 25s · #SC-2'), st);
  assert.equal(ev.bonusShare, 0);
  assert.ok(ev.reasons.some((r) => r.code === 'bonus-lost'));
});

test('surge in the current zone is added to pay', () => {
  const st = initialState();
  st.surges.push({ platform: 'FeastGo', zone: 'guindy', extra: 20, until: st.clock + 30 });
  const ev = evaluateOffer(offer('FeastGo · New order ₹40 · Pickup 1 km · Drop 2 km · Saidapet · Accept in 25s · #FG-3'), st);
  assert.equal(ev.pay, 60);
});

test('no empty return from a busy zone', () => {
  assert.equal(returnLeg('tnagar', 13 * 60).km, 0);
  assert.ok(returnLeg('velachery', 13 * 60).km > 0);
});

test('earnings add up across platforms, net of fuel', () => {
  const s = earningsSummary(initialState());
  assert.equal(s.orders, 7);
  assert.equal(s.gross, 41 + 36 + 52 + 39 + 47 + 44 + 42);
  assert.equal(s.byPlatform.FeastGo.orders, 4);
  assert.ok(s.net < s.gross);
});

test('best zone ranking is sorted by score', () => {
  const st = initialState();
  st.clock = 13 * 60;
  const z = bestZone(st);
  assert.ok(z.ranked[0].score >= z.ranked[1].score);
});

test('payout reconciliation finds the delivered orders missing from the settlement', () => {
  const st = initialState();
  const stmt = yesterdayStatement(st);
  const rec = reconcilePayout(st, 'FeastGo', '29 Nov', stmt.paidIds);
  assert.equal(rec.recorded, 14);
  assert.equal(rec.paid, 12);
  assert.equal(rec.missing.length, 2);
  assert.equal(rec.shortBy, rec.missing.reduce((a, o) => a + o.earned, 0));
  const text = disputeText(rec, st.rider);
  for (const o of rec.missing) assert.ok(text.includes(o.orderId));
});

test('rider commands in Hindi, Hinglish and English', () => {
  const cases = {
    'haan le lo': 'accept', 'ले लो': 'accept', 'take it': 'accept',
    'chhod do': 'skip', 'छोड़ दो': 'skip', skip: 'skip',
    'aaj kitna hua': 'earnings', 'आज कितना हुआ': 'earnings', 'how much today?': 'earnings',
    'bonus kitna door': 'bonus', 'बोनस कितना दूर': 'bonus',
    'kahan jaun': 'zone', 'कहाँ जाऊँ': 'zone', 'where should I go?': 'zone',
    'accident hua': 'accident', 'एक्सीडेंट हुआ': 'accident',
    'payout kam aaya': 'payout', 'पेआउट कम आया': 'payout',
    'phir se bolo': 'repeat', 'what is the weather': null,
  };
  for (const [text, intent] of Object.entries(cases)) assert.equal(parseCommand(text).intent, intent, text);
});

test('offer announcement leads with numbers and verdict, in both languages', () => {
  const st = initialState();
  const ev = evaluateOffer(offer('FeastGo · New order ₹38 · Pickup 1.1 km · Drop 4.8 km · Velachery · Accept in 25s · #FG-1'), st);
  assert.match(offerLine(ev, 'en'), /^FeastGo order\. 38 rupees, Velachery.*Skip it\./);
  assert.match(offerLine(ev, 'hi'), /छोड़ दो।/);
});
