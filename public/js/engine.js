// Raahi's decision engine. Pure functions over the rider's own record, so the
// same logic runs in the browser, in tests and (later) on the phone.

import { ZONES, zoneById, roadKm } from './zones.js';

export const DEFAULT_CONFIG = {
  fuelPerKm: 2.4,        // ₹ per km, 110cc bike at ~45 km/l and ₹105/l petrol
  speedKmph: 18,         // average city riding speed
  pickupWaitMin: 6,      // average wait at the restaurant or store
  handoverMin: 3,        // parking + handover at the drop
  targetPerHour: 160,    // the rider's own goal, ₹ per hour after fuel
  ordersPerHour: 2.4,    // the rider's usual pace, learned from history
  lowDemand: 0.5,        // below this, the rider will likely ride back empty
};

const round = (n) => Math.round(n);
const hourOf = (clock) => Math.floor(clock / 60) % 24;

export function demandAt(zoneId, clock) {
  const z = zoneById(zoneId);
  return z ? z.demand[hourOf(clock)] : 0;
}

/** Where the rider would ride to after a drop in a quiet zone, and how far. */
export function returnLeg(dropZoneId, clock, cfg = DEFAULT_CONFIG) {
  const drop = zoneById(dropZoneId);
  if (!drop) return { km: 0, to: null };
  if (demandAt(drop.id, clock) >= cfg.lowDemand) return { km: 0, to: null };
  let best = null;
  for (const z of ZONES) {
    if (z.id === drop.id || demandAt(z.id, clock) < 0.6) continue;
    const km = roadKm(drop, z);
    if (!best || km < best.km) best = { km, to: z.id };
  }
  return best || { km: 0, to: null };
}

export function activeSurges(state, clock = state.clock) {
  return (state.surges || []).filter((s) => s.until > clock);
}

export function incentiveReachable(inc, state) {
  const cfg = { ...DEFAULT_CONFIG, ...state.config };
  const left = inc.deadline - state.clock;
  if (left <= 0 || inc.remaining <= 0) return false;
  return inc.remaining <= Math.floor((cfg.ordersPerHour * 0.9 * left) / 60);
}

export function incentiveStatus(state) {
  return Object.entries(state.incentives || {}).map(([platform, inc]) => {
    const left = Math.max(0, inc.deadline - state.clock);
    return {
      platform,
      remaining: inc.remaining,
      bonus: inc.bonus,
      deadline: inc.deadline,
      minutesLeft: left,
      reachable: incentiveReachable(inc, state),
      done: inc.remaining <= 0,
    };
  });
}

/**
 * Judge one order offer. Returns the numbers, a verdict and the reasons behind it.
 * verdict: 'take' | 'maybe' | 'skip'
 */
export function evaluateOffer(offer, state) {
  const cfg = { ...DEFAULT_CONFIG, ...state.config };
  const reasons = [];
  const surge = activeSurges(state).find((s) => s.platform === offer.platform && s.zone === state.zone);
  const pay = offer.pay + (surge ? surge.extra : 0);
  if (surge) reasons.push({ code: 'surge', extra: surge.extra });

  const tripKm = offer.pickupKm + offer.dropKm;
  const back = returnLeg(offer.dropZone, state.clock, cfg);
  const totalKm = tripKm + back.km;
  const minutes = cfg.pickupWaitMin + cfg.handoverMin + (totalKm / cfg.speedKmph) * 60;
  const fuel = totalKm * cfg.fuelPerKm;

  const inc = state.incentives?.[offer.platform];
  let bonusShare = 0;
  if (inc && inc.remaining > 0) {
    if (incentiveReachable(inc, state)) {
      bonusShare = inc.bonus / inc.remaining;
      reasons.push({ code: 'bonus', remaining: inc.remaining, bonus: inc.bonus });
    } else {
      reasons.push({ code: 'bonus-lost', remaining: inc.remaining, bonus: inc.bonus });
    }
  }
  if (back.km > 0) reasons.push({ code: 'empty-return', km: back.km, to: back.to, zone: offer.dropZone });

  const net = pay - fuel + bonusShare;
  const perHour = (net / minutes) * 60;
  const perKm = pay / Math.max(tripKm, 0.1);

  let verdict = perHour >= cfg.targetPerHour ? 'take' : perHour >= cfg.targetPerHour * 0.8 ? 'maybe' : 'skip';

  // A better option right here? Mention an active surge on another platform nearby.
  const alt = activeSurges(state)
    .filter((s) => s.platform !== offer.platform)
    .map((s) => ({ ...s, km: roadKm(zoneById(state.zone), zoneById(s.zone)) }))
    .filter((s) => s.km <= 4)
    .sort((a, b) => b.extra - a.extra)[0];
  if (alt && verdict !== 'take') reasons.push({ code: 'alternative', platform: alt.platform, zone: alt.zone, extra: alt.extra, km: alt.km });

  return {
    offer,
    verdict,
    pay: round(pay),
    tripKm: Math.round(tripKm * 10) / 10,
    returnKm: back.km,
    totalKm: Math.round(totalKm * 10) / 10,
    minutes: round(minutes),
    fuel: round(fuel),
    bonusShare: round(bonusShare),
    net: round(net),
    perHour: round(perHour),
    perKm: Math.round(perKm * 10) / 10,
    reasons,
  };
}

/** Today's earnings across every platform, from the rider's own record. */
export function earningsSummary(state) {
  const cfg = { ...DEFAULT_CONFIG, ...state.config };
  const delivered = (state.orders || []).filter((o) => o.status === 'delivered' && o.day === state.day);
  const byPlatform = {};
  let gross = 0;
  let km = 0;
  for (const o of delivered) {
    byPlatform[o.platform] = byPlatform[o.platform] || { orders: 0, earned: 0 };
    byPlatform[o.platform].orders += 1;
    byPlatform[o.platform].earned += o.earned;
    gross += o.earned;
    km += o.km || 0;
  }
  const bonuses = (state.bonusesEarned || []).filter((b) => b.day === state.day).reduce((s, b) => s + b.amount, 0);
  gross += bonuses;
  const fuel = km * cfg.fuelPerKm;
  const hours = Math.max((state.clock - state.shiftStart) / 60, 0.25);
  return {
    orders: delivered.length,
    gross: round(gross),
    bonuses: round(bonuses),
    fuel: round(fuel),
    net: round(gross - fuel),
    hours: Math.round(hours * 10) / 10,
    perHour: round((gross - fuel) / hours),
    byPlatform,
  };
}

/** The best zone to wait in right now: demand, surges, and how far it is. */
export function bestZone(state) {
  const here = zoneById(state.zone);
  const surges = activeSurges(state);
  const scored = ZONES.map((z) => {
    const km = roadKm(here, z);
    const surge = surges.filter((s) => s.zone === z.id).reduce((m, s) => (s.extra > (m?.extra || 0) ? s : m), null);
    const score = demandAt(z.id, state.clock) + (surge ? surge.extra / 50 : 0) - km * 0.05;
    return { zone: z.id, km, demand: demandAt(z.id, state.clock), surge, score };
  }).sort((a, b) => b.score - a.score);
  return { best: scored[0], here: scored.find((s) => s.zone === state.zone), ranked: scored };
}

/** Compare a platform payout statement with Raahi's own record of delivered orders. */
export function reconcilePayout(state, platform, day, paidIds) {
  const paid = new Set(paidIds);
  const recorded = (state.orders || []).filter((o) => o.platform === platform && o.day === day && o.status === 'delivered');
  const missing = recorded.filter((o) => !paid.has(o.orderId));
  return {
    platform,
    day,
    recorded: recorded.length,
    paid: paidIds.length,
    missing,
    shortBy: missing.reduce((s, o) => s + o.earned, 0),
  };
}

export function disputeText(rec, rider) {
  const lines = [
    `To: ${rec.platform} Partner Support`,
    `Subject: Missing payment for ${rec.missing.length} delivered order(s) on ${rec.day}`,
    '',
    `Partner: ${rider.name} (ID ${rider.ids?.[rec.platform] || 'on file'})`,
    `My settlement for ${rec.day} covers ${rec.paid} orders. My delivery record shows ${rec.recorded} delivered orders.`,
    'These orders were delivered but are not in the settlement:',
    ...rec.missing.map((o) => `  • #${o.orderId}  delivered ${fmtClock(o.deliveredAt)}  ₹${o.earned}`),
    '',
    `Amount short: ₹${rec.shortBy}. Please credit it or explain the deduction.`,
    'Each order above is in my time-stamped delivery record and can be verified.',
  ];
  return lines.join('\n');
}

export function fmtClock(min) {
  if (min == null) return '';
  const h = Math.floor(min / 60) % 24;
  const m = Math.round(min % 60);
  const ap = h >= 12 ? 'PM' : 'AM';
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${ap}`;
}
