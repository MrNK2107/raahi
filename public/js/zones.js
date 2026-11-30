// South Chennai delivery zones on a simple km grid (origin near Guindy).
// demand[h] is relative order demand (0..1) for each hour of the day, built
// from a base level and the lunch / dinner peaks of the zone type.

const PROFILES = {
  office: { base: 0.35, lunch: 0.95, dinner: 0.45 },
  market: { base: 0.5, lunch: 0.8, dinner: 0.9 },
  residential: { base: 0.3, lunch: 0.45, dinner: 0.85 },
  mixed: { base: 0.4, lunch: 0.7, dinner: 0.75 },
};

function curve({ base, lunch, dinner }) {
  const d = [];
  for (let h = 0; h < 24; h++) {
    let v = base * (h < 7 ? 0.2 : h < 11 ? 0.7 : 1);
    if (h >= 12 && h <= 14) v = Math.max(v, lunch - (h === 14 ? 0.15 : 0));
    if (h >= 19 && h <= 22) v = Math.max(v, dinner - (h === 22 ? 0.2 : 0));
    d.push(Math.round(v * 100) / 100);
  }
  return d;
}

export const ZONES = [
  { id: 'tnagar', name: 'T Nagar', ta: 'தி.நகர்', hi: 'टी नगर', x: 1.5, y: 4.5, kind: 'market' },
  { id: 'mylapore', name: 'Mylapore', ta: 'மயிலாப்பூர்', hi: 'मायलापुर', x: 4.6, y: 5.6, kind: 'mixed' },
  { id: 'saidapet', name: 'Saidapet', ta: 'சைதாப்பேட்டை', hi: 'सैदापेट', x: 0.8, y: 2.2, kind: 'residential' },
  { id: 'guindy', name: 'Guindy', ta: 'கிண்டி', hi: 'गिंडी', x: 0, y: 0, kind: 'office' },
  { id: 'adyar', name: 'Adyar', ta: 'அடையார்', hi: 'अड्यार', x: 4.4, y: 1.4, kind: 'mixed' },
  { id: 'besant', name: 'Besant Nagar', ta: 'பெசன்ட் நகர்', hi: 'बेसेंट नगर', x: 6.2, y: 0.6, kind: 'residential' },
  { id: 'velachery', name: 'Velachery', ta: 'வேளச்சேரி', hi: 'वेलाचेरी', x: 1.6, y: -4.2, kind: 'residential' },
  { id: 'taramani', name: 'Taramani', ta: 'தரமணி', hi: 'तारामणि', x: 3.8, y: -2.6, kind: 'office' },
  { id: 'thiruvanmiyur', name: 'Thiruvanmiyur', ta: 'திருவான்மியூர்', hi: 'तिरुवनमियुर', x: 6.0, y: -1.8, kind: 'mixed' },
  { id: 'perungudi', name: 'Perungudi', ta: 'பெருங்குடி', hi: 'पेरुंगुडी', x: 4.6, y: -5.4, kind: 'office' },
].map((z) => ({ ...z, demand: curve(PROFILES[z.kind]) }));

// A few local adjustments so the lunch hour has a clear shape.
ZONES.find((z) => z.id === 'velachery').demand[13] = 0.3;
ZONES.find((z) => z.id === 'velachery').demand[12] = 0.32;

export const zoneById = (id) => ZONES.find((z) => z.id === id) || null;

export function findZone(text) {
  if (!text) return null;
  const t = String(text).toLowerCase().replace(/[^a-zऀ-ॿ஀-௿ ]/g, ' ');
  return ZONES.find((z) => t.includes(z.name.toLowerCase()) || t.includes(z.ta) || t.includes(z.hi)) || null;
}

/** Road distance estimate between two zones: straight line x 1.3 for Chennai streets. */
export function roadKm(a, b) {
  if (!a || !b) return 0;
  return Math.round(Math.hypot(a.x - b.x, a.y - b.y) * 1.3 * 10) / 10;
}
