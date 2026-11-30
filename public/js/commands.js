// What the rider said -> what they want. Works on Hindi (Devanagari), Hinglish
// (Latin script) and English, since Indian speech recognisers return any of them.

const INTENTS = [
  ['accident', [/accident/, /एक्सीडेंट/, /दुर्घटना/, /gir gaya/, /गिर गया/, /takkar/, /टक्कर/, /help me/, /bachao/, /बचाओ/]],
  ['payout', [/payout/, /पेआउट/, /पे आउट/, /paisa kam/, /पैसा कम/, /पैसे कम/, /kam aaya/, /कम आया/, /settlement/, /short/]],
  ['earnings', [/kitna hua/, /कितना हुआ/, /kitna kamaya/, /कितना कमाया/, /kamai/, /कमाई/, /earn/, /how much/, /today'?s total/]],
  ['bonus', [/bonus/, /बोनस/, /incentive/, /इंसेंटिव/, /target/, /टारगेट/]],
  ['zone', [/kahan jaun/, /kahan jau/, /कहां जाऊं/, /कहाँ जाऊँ/, /कहां जाऊ/, /कहाँ जाऊं/, /where (should|do) i go/, /where to go/, /best (area|zone)/]],
  ['repeat', [/phir se/, /फिर से/, /dobara/, /दोबारा/, /repeat/, /say (it )?again/]],
  ['skip', [/chhod/, /chod/, /छोड़/, /छोड/, /nahi chahiye/, /नहीं चाहिए/, /\bskip\b/, /\breject\b/, /^no\b/, /^nahi\b/, /^नहीं/]],
  ['accept', [/le lo/, /ले लो/, /le le/, /ले ले/, /\baccept\b/, /take it/, /^haan/, /^हां/, /^हाँ/, /^yes\b/, /\bok\b.*le/]],
];

export function parseCommand(text) {
  const t = String(text || '').toLowerCase().trim();
  if (!t) return { intent: null, text: '' };
  for (const [intent, patterns] of INTENTS) {
    if (patterns.some((re) => re.test(t))) return { intent, text: t };
  }
  return { intent: null, text: t };
}
