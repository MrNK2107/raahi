// Read-mode monitor. On a phone, Raahi reads the platform apps' notifications
// and offer screens through Android's NotificationListenerService and an
// AccessibilityService (with the rider's consent). Both hand Raahi plain text.
// This module turns that text into structured events. The web prototype feeds
// it the same kind of text from the shift simulator.

import { findZone } from './zones.js';

const num = (s) => Number(String(s).replace(/[,\s]/g, ''));

const PATTERNS = [
  {
    // "FeastGo · New order ₹42 · Pickup 1.2 km · Drop 4.6 km · Velachery · Accept in 25s · #FG-20931"
    type: 'offer',
    re: /new (?:order|trip)\s*₹\s*([\d,]+).*?pickup\s*([\d.]+)\s*km.*?drop\s*([\d.]+)\s*km\s*·\s*([^·]+?)\s*·\s*accept in\s*(\d+)\s*s(?:.*?#([A-Z0-9-]+))?/i,
    build: (m) => ({ pay: num(m[1]), pickupKm: Number(m[2]), dropKm: Number(m[3]), dropZone: findZone(m[4])?.id || null, dropText: m[4].trim(), expiresIn: Number(m[5]), orderId: m[6] || null }),
  },
  {
    // "FeastGo · Delivered #FG-20931 · You earned ₹42"
    type: 'delivered',
    re: /delivered\s*#([A-Z0-9-]+).*?earned\s*₹\s*([\d,]+)/i,
    build: (m) => ({ orderId: m[1], amount: num(m[2]) }),
  },
  {
    // "SwiftCart · Bonus: 11 more orders by 3:00 PM to earn ₹300"
    type: 'incentive',
    re: /(\d+)\s*more orders by\s*(\d{1,2}):(\d{2})\s*(am|pm).*?₹\s*([\d,]+)/i,
    build: (m) => {
      let h = Number(m[2]) % 12;
      if (m[4].toLowerCase() === 'pm') h += 12;
      return { remaining: Number(m[1]), deadline: h * 60 + Number(m[3]), bonus: num(m[5]) };
    },
  },
  {
    // "SwiftCart · Surge +₹25/order in Adyar until 2:00 PM"
    type: 'surge',
    re: /surge\s*\+?\s*₹\s*([\d,]+).*?in\s+([A-Za-z ]+?)\s+until\s*(\d{1,2}):(\d{2})\s*(am|pm)/i,
    build: (m) => {
      let h = Number(m[3]) % 12;
      if (m[5].toLowerCase() === 'pm') h += 12;
      return { extra: num(m[1]), zone: findZone(m[2])?.id || null, until: h * 60 + Number(m[4]) };
    },
  },
  {
    // "FeastGo · Weekly payout ₹6,120 credited for 24–30 Nov"
    type: 'payout',
    re: /payout\s*₹\s*([\d,]+)\s*credited/i,
    build: (m) => ({ amount: num(m[1]) }),
  },
];

/** Parse one notification: "<Platform> · <text>". Returns null for anything Raahi ignores. */
export function parseNotification(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const [platform, ...rest] = raw.split('·').map((s) => s.trim());
  const text = rest.join(' · ');
  if (!platform || !text) return null;
  for (const p of PATTERNS) {
    const m = text.match(p.re);
    if (m) return { type: p.type, platform, ...p.build(m), raw };
  }
  return null;
}
