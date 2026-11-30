// Tamper-evident incident record.
// Each entry's hash covers the previous hash, so changing, removing or
// reordering any entry breaks the chain. A rider can hand the exported JSON to
// an insurer, a union or the police, and anyone can re-check it.

export function canonical(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  const keys = Object.keys(value).filter((k) => value[k] !== undefined).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`).join(',')}}`;
}

export async function sha256(text) {
  const data = new TextEncoder().encode(text);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

const GENESIS = 'RAAHI-v1-INCIDENT|';

function body(entry) {
  const { hash, ...rest } = entry;
  return rest;
}

export const hashEntry = (entry) => sha256(`${entry.prev}|${canonical(body(entry))}`);

export class IncidentRecord {
  constructor() {
    this.meta = null;
    this.genesis = null;
    this.entries = [];
    this.head = null;
    this._queue = Promise.resolve();
  }

  async open(meta) {
    this.meta = meta;
    this.genesis = await sha256(GENESIS + canonical(meta));
    this.head = this.genesis;
    return this;
  }

  /** Append an entry. Calls are serialised so chain order matches call order. */
  add(entry, at = new Date().toISOString()) {
    const task = this._queue.then(async () => {
      const e = { seq: this.entries.length, t: at, ...entry, prev: this.head };
      e.hash = await hashEntry(e);
      this.entries.push(e);
      this.head = e.hash;
      return e;
    });
    this._queue = task.catch(() => {});
    return task;
  }

  toJSON() {
    return { format: 'raahi-incident-v1', meta: this.meta, genesis: this.genesis, entries: this.entries, head: this.head };
  }
}

/** Re-check an exported record. Returns { ok, checked, brokenAt, reason }. */
export async function verifyRecord(rec) {
  if (!rec || rec.format !== 'raahi-incident-v1') return { ok: false, checked: 0, brokenAt: null, reason: 'Not a Raahi incident record' };
  const genesis = await sha256(GENESIS + canonical(rec.meta));
  if (genesis !== rec.genesis) return { ok: false, checked: 0, brokenAt: -1, reason: 'Header (rider, phone, start time) was changed' };
  let prev = genesis;
  for (let i = 0; i < rec.entries.length; i++) {
    const e = rec.entries[i];
    if (e.seq !== i) return { ok: false, checked: i, brokenAt: i, reason: `Entry ${i} is missing or out of order` };
    if (e.prev !== prev) return { ok: false, checked: i, brokenAt: i, reason: `Entry ${i} does not follow entry ${i - 1}` };
    if ((await hashEntry(e)) !== e.hash) return { ok: false, checked: i, brokenAt: i, reason: `Entry ${i} was edited after it was recorded` };
    prev = e.hash;
  }
  if (prev !== rec.head) return { ok: false, checked: rec.entries.length, brokenAt: rec.entries.length, reason: 'Entries were removed from the end' };
  return { ok: true, checked: rec.entries.length, brokenAt: null, reason: null };
}
