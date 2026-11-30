import test from 'node:test';
import assert from 'node:assert/strict';
import { IncidentRecord, verifyRecord } from '../public/js/record.js';

async function sample() {
  const r = await new IncidentRecord().open({ rider: 'Test Rider', startedAt: '2026-11-30T07:40:00Z' });
  await r.add({ kind: 'incident-start', place: 'T Nagar' }, '2026-11-30T07:40:01Z');
  await r.add({ kind: 'rider-account', words: 'car hit me from behind' }, '2026-11-30T07:40:20Z');
  await r.add({ kind: 'claim-draft', text: 'claim' }, '2026-11-30T07:40:21Z');
  return JSON.parse(JSON.stringify(r.toJSON()));
}

test('an untouched record verifies', async () => {
  const v = await verifyRecord(await sample());
  assert.equal(v.ok, true);
  assert.equal(v.checked, 3);
});

test('editing the rider account breaks the chain at that entry', async () => {
  const rec = await sample();
  rec.entries[1].words = 'I jumped the signal';
  const v = await verifyRecord(rec);
  assert.equal(v.ok, false);
  assert.equal(v.brokenAt, 1);
});

test('removing, reordering or changing the header is caught', async () => {
  let rec = await sample();
  rec.entries.pop();
  assert.equal((await verifyRecord(rec)).ok, false);
  rec = await sample();
  [rec.entries[0], rec.entries[1]] = [rec.entries[1], rec.entries[0]];
  assert.equal((await verifyRecord(rec)).ok, false);
  rec = await sample();
  rec.meta.rider = 'Someone else';
  assert.equal((await verifyRecord(rec)).ok, false);
});
