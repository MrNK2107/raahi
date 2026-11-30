// A lunch shift in South Chennai. The platform apps here (FeastGo, SwiftCart)
// are fictional stand-ins: they post the same kind of notifications and offer
// screens that real delivery apps do, and Raahi reads them as text.

const T = (h, m) => h * 60 + m;

export const RIDER = {
  name: 'Murugan K',
  phone: '+91 98xxx 41207',
  vehicle: 'TN 09 BX 4471 (110cc)',
  ids: { FeastGo: 'FG-77812', SwiftCart: 'SC-40551' },
  emergency: { name: 'Selvi (wife)', phone: '+91 94xxx 10388' },
  insurer: 'Gig cover policy GC-2291-0457',
};

export const PLATFORMS = {
  FeastGo: { color: '#ff6b3d', short: 'FG' },
  SwiftCart: { color: '#2bb673', short: 'SC' },
};

function seedOrders() {
  const orders = [];
  // Today, before the demo starts (10:00 - 12:40).
  const today = [
    ['FeastGo', 'FG-20811', 41, 4.6, T(10, 22)], ['SwiftCart', 'SC-88041', 36, 3.1, T(10, 48)],
    ['FeastGo', 'FG-20844', 52, 5.8, T(11, 9)], ['SwiftCart', 'SC-88063', 39, 3.4, T(11, 31)],
    ['FeastGo', 'FG-20870', 47, 4.9, T(11, 52)], ['FeastGo', 'FG-20893', 44, 4.2, T(12, 14)],
    ['SwiftCart', 'SC-88097', 42, 3.8, T(12, 33)],
  ];
  for (const [platform, orderId, earned, km, at] of today) {
    orders.push({ platform, orderId, earned, km, deliveredAt: at, status: 'delivered', day: '30 Nov' });
  }
  // Yesterday: 14 FeastGo deliveries. The settlement will leave two of them out.
  const pays = [38, 45, 51, 42, 39, 56, 44, 47, 40, 62, 43, 48, 41, 46];
  pays.forEach((earned, i) => {
    orders.push({
      platform: 'FeastGo', orderId: `FG-19${String(702 + i * 7)}`, earned, km: 4 + (i % 4) * 0.7,
      deliveredAt: T(11, 5) + i * 38, status: 'delivered', day: '29 Nov',
    });
  });
  return orders;
}

export function initialState() {
  return {
    day: '30 Nov',
    clock: T(12, 40),
    shiftStart: T(10, 0),
    zone: 'guindy',
    rider: RIDER,
    config: {},
    orders: seedOrders(),
    incentives: {},
    surges: [],
    bonusesEarned: [],
  };
}

/** Yesterday's FeastGo settlement: two delivered orders are missing from it. */
export function yesterdayStatement(state) {
  const ids = state.orders.filter((o) => o.platform === 'FeastGo' && o.day === '29 Nov').map((o) => o.orderId);
  const missing = new Set([ids[5], ids[9]]);
  const paid = ids.filter((id) => !missing.has(id));
  const amount = state.orders.filter((o) => paid.includes(o.orderId)).reduce((s, o) => s + o.earned, 0);
  return { paidIds: paid, amount };
}

/**
 * The scripted shift: what the platform apps post, in order.
 * kind 'notify' = a notification; kind 'offer' = an offer screen + notification.
 */
export const SCRIPT = [
  { at: T(12, 41), kind: 'notify', platform: 'SwiftCart', text: 'Bonus: 4 more orders by 3:00 PM to earn ₹250' },
  { at: T(12, 42), kind: 'notify', platform: 'FeastGo', text: 'Surge +₹20/order in Adyar until 2:00 PM' },
  { at: T(12, 44), kind: 'offer', platform: 'FeastGo', text: 'New order ₹38 · Pickup 1.1 km · Drop 4.8 km · Velachery · Accept in 25s · #FG-20931', restaurant: 'Hotel Saravana Bhavan, Guindy' },
  { at: T(12, 46), kind: 'offer', platform: 'SwiftCart', text: 'New order ₹46 · Pickup 0.6 km · Drop 2.6 km · T Nagar · Accept in 25s · #SC-88120', restaurant: 'SwiftCart dark store, Guindy' },
  { at: T(13, 8), kind: 'notify', platform: 'SwiftCart', text: 'Delivered #SC-88120 · You earned ₹46' },
  { at: T(13, 10), kind: 'offer', platform: 'FeastGo', text: 'New order ₹62 · Pickup 0.8 km · Drop 3.4 km · Mylapore · Accept in 25s · #FG-20977', restaurant: 'A2B, T Nagar' },
  { at: T(13, 26), kind: 'notify', platform: 'FeastGo', text: 'Weekly payout ₹{amount} credited for 29 Nov', statement: true },
];
