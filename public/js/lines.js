// Everything Raahi says, in English and Hindi. Short, numbers first: the rider
// hears this on a moving bike through one earphone.

import { zoneById } from './zones.js';
import { fmtClock } from './engine.js';

const zn = (id, lang) => {
  const z = zoneById(id);
  if (!z) return id || '';
  return lang === 'hi' ? z.hi : z.name;
};

const reasonText = {
  en: {
    surge: (r) => `includes ${r.extra} rupees surge`,
    bonus: (r) => `counts toward your bonus, ${r.remaining} orders to ${r.bonus} rupees`,
    'bonus-lost': (r) => `the ${r.bonus} rupee bonus is out of reach`,
    'empty-return': (r) => `${zn(r.zone, 'en')} is quiet right now, you ride ${r.km} kilometres back empty`,
    alternative: (r) => `${r.platform} has ${r.extra} rupees surge in ${zn(r.zone, 'en')}, ${r.km} kilometres away`,
  },
  hi: {
    surge: (r) => `${r.extra} रुपये सर्ज मिलाकर`,
    bonus: (r) => `बोनस में गिना जाएगा, ${r.remaining} ऑर्डर और, ${r.bonus} रुपये`,
    'bonus-lost': (r) => `${r.bonus} रुपये का बोनस अब नहीं बनेगा`,
    'empty-return': (r) => `${zn(r.zone, 'hi')} में अभी ऑर्डर नहीं हैं, ${r.km} किलोमीटर खाली लौटना पड़ेगा`,
    alternative: (r) => `${r.platform} पर ${zn(r.zone, 'hi')} में ${r.extra} रुपये सर्ज है, ${r.km} किलोमीटर दूर`,
  },
};

export function reasonLine(r, lang) {
  return reasonText[lang]?.[r.code]?.(r) || '';
}

const VERDICT = {
  en: { take: 'Take it.', maybe: 'Your call.', skip: 'Skip it.' },
  hi: { take: 'ले लो।', maybe: 'सोच लो।', skip: 'छोड़ दो।' },
};

export const verdictWord = (v, lang) => VERDICT[lang][v];

export function offerLine(ev, lang, { voiceAccept = false } = {}) {
  const o = ev.offer;
  const reasons = ev.reasons.map((r) => reasonLine(r, lang)).filter(Boolean);
  if (lang === 'hi') {
    const parts = [
      `${o.platform} ऑर्डर। ${ev.pay} रुपये, ${zn(o.dropZone, 'hi')}, ${ev.tripKm} किलोमीटर।`,
      VERDICT.hi[ev.verdict],
      reasons.length ? `${reasons.join('। ')}।` : '',
      `पेट्रोल के बाद ${ev.perHour} रुपये घंटा।`,
      voiceAccept && ev.verdict !== 'skip' ? 'लेना है तो बोलो, ले लो।' : '',
    ];
    return parts.filter(Boolean).join(' ');
  }
  const parts = [
    `${o.platform} order. ${ev.pay} rupees, ${zn(o.dropZone, 'en')}, ${ev.tripKm} kilometres.`,
    VERDICT.en[ev.verdict],
    reasons.length ? `${cap(reasons.join('. '))}.` : '',
    `${ev.perHour} rupees an hour after fuel.`,
    voiceAccept && ev.verdict !== 'skip' ? "Say 'take it' to accept." : '',
  ];
  return parts.filter(Boolean).join(' ');
}

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

export function earningsLine(s, lang) {
  const parts = Object.entries(s.byPlatform).map(([p, v]) => (lang === 'hi' ? `${p} ${v.earned}` : `${p} ${v.earned}`));
  if (lang === 'hi') {
    return `आज ${s.orders} ऑर्डर, ${s.gross} रुपये। ${parts.join(', ')}। पेट्रोल ${s.fuel} रुपये, हाथ में ${s.net} रुपये। ${s.perHour} रुपये घंटा।`;
  }
  return `Today ${s.orders} orders, ${s.gross} rupees. ${parts.join(', ')}. Fuel ${s.fuel} rupees, so ${s.net} in hand. That is ${s.perHour} rupees an hour.`;
}

export function bonusLine(list, lang) {
  if (!list.length) return lang === 'hi' ? 'अभी कोई बोनस चालू नहीं है।' : 'No bonus is running right now.';
  return list.map((b) => {
    const by = fmtClock(b.deadline);
    if (b.done) return lang === 'hi' ? `${b.platform} बोनस ${b.bonus} रुपये पूरा हो गया।` : `${b.platform} bonus of ${b.bonus} rupees is done.`;
    if (lang === 'hi') {
      return b.reachable
        ? `${b.platform}: ${by} तक ${b.remaining} ऑर्डर और, फिर ${b.bonus} रुपये। बन जाएगा, ${b.platform} के ऑर्डर पहले लो।`
        : `${b.platform}: ${b.remaining} ऑर्डर बाकी, समय कम है। ये बोनस छोड़ दो, ऑर्डर की कमाई देखो।`;
    }
    return b.reachable
      ? `${b.platform}: ${b.remaining} more orders by ${by} for ${b.bonus} rupees. You can make it, so give ${b.platform} orders priority.`
      : `${b.platform}: ${b.remaining} orders left and not enough time. Drop this bonus and judge orders on pay alone.`;
  }).join(' ');
}

export function zoneLine(z, lang) {
  const b = z.best;
  const surge = b.surge ? (lang === 'hi' ? `, ${b.surge.platform} पर ${b.surge.extra} रुपये सर्ज` : `, plus ${b.surge.extra} rupees ${b.surge.platform} surge`) : '';
  if (b.zone === z.here.zone) {
    return lang === 'hi' ? `यहीं रुको, ${zn(b.zone, 'hi')} में अभी सबसे ज़्यादा ऑर्डर हैं।` : `Stay here. ${zn(b.zone, 'en')} is the busiest spot right now.`;
  }
  return lang === 'hi'
    ? `${zn(b.zone, 'hi')} जाओ, ${b.km} किलोमीटर${surge}। वहाँ अभी ऑर्डर ज़्यादा हैं।`
    : `Head to ${zn(b.zone, 'en')}, ${b.km} kilometres${surge}. Demand there is high right now.`;
}

export const LINES = {
  en: {
    hello: 'Raahi is on. I am reading FeastGo and SwiftCart.',
    accepted: (p) => `Accepted on ${p}.`,
    acceptedSelf: (p) => `You accepted the ${p} order.`,
    skipped: 'Skipped.',
    noOffer: 'There is no open order right now.',
    expired: (p) => `${p} order expired.`,
    delivered: (p, amt) => `Delivered. ${amt} rupees from ${p}.`,
    bonusDone: (p, amt) => `${p} bonus done. ${amt} rupees added.`,
    incentive: (b) => `New ${b.platform} bonus. ${b.remaining} orders by ${fmtClock(b.deadline)} for ${b.bonus} rupees. ${b.reachable ? 'You can make it.' : 'Hard to make it.'}`,
    surge: (s) => `${s.platform} surge, ${s.extra} rupees extra per order in ${zn(s.zone, 'en')} until ${fmtClock(s.until)}.`,
    accidentAsk: 'I am recording. Are you hurt? Tell me what happened.',
    accidentDone: (contact) => `Saved and sealed. I have alerted ${contact} with your location, and your insurance claim is ready.`,
    payoutOk: (p) => `${p} payout matches your record.`,
    payoutShort: (r) => `${r.platform} paid for ${r.paid} of your ${r.recorded} orders on ${r.day}. ${r.missing.length} orders, ${r.shortBy} rupees, are missing. Your complaint is ready to send.`,
    noPayout: 'No payout to check yet.',
    unknown: "Sorry, I didn't get that. You can ask: how much today, bonus, where to go.",
    voiceAcceptOff: 'Voice accept is off. Tap accept in the app, or turn on voice accept in settings.',
  },
  hi: {
    hello: 'राही चालू है। मैं FeastGo और SwiftCart पढ़ रहा हूँ।',
    accepted: (p) => `${p} पर ले लिया।`,
    acceptedSelf: (p) => `आपने ${p} ऑर्डर ले लिया।`,
    skipped: 'छोड़ दिया।',
    noOffer: 'अभी कोई ऑर्डर नहीं है।',
    expired: (p) => `${p} ऑर्डर का समय खत्म।`,
    delivered: (p, amt) => `डिलीवर हो गया। ${p} से ${amt} रुपये।`,
    bonusDone: (p, amt) => `${p} बोनस पूरा। ${amt} रुपये जुड़ गए।`,
    incentive: (b) => `नया ${b.platform} बोनस। ${fmtClock(b.deadline)} तक ${b.remaining} ऑर्डर, ${b.bonus} रुपये। ${b.reachable ? 'बन जाएगा।' : 'मुश्किल है।'}`,
    surge: (s) => `${s.platform} सर्ज, ${zn(s.zone, 'hi')} में हर ऑर्डर पर ${s.extra} रुपये ज़्यादा, ${fmtClock(s.until)} तक।`,
    accidentAsk: 'मैं रिकॉर्ड कर रहा हूँ। चोट लगी? बताओ क्या हुआ।',
    accidentDone: (contact) => `सेव और सील हो गया। ${contact} को आपकी लोकेशन भेज दी है, और बीमा क्लेम तैयार है।`,
    payoutOk: (p) => `${p} का पेआउट आपके रिकॉर्ड से मिलता है।`,
    payoutShort: (r) => `${r.platform} ने ${r.day} के ${r.recorded} में से ${r.paid} ऑर्डर का पैसा दिया। ${r.missing.length} ऑर्डर, ${r.shortBy} रुपये, गायब हैं। शिकायत तैयार है।`,
    noPayout: 'अभी कोई पेआउट नहीं आया।',
    unknown: 'समझ नहीं आया। पूछ सकते हो: आज कितना हुआ, बोनस, कहाँ जाऊँ।',
    voiceAcceptOff: 'वॉइस से लेना बंद है। ऐप में Accept दबाओ, या सेटिंग में चालू करो।',
  },
};
