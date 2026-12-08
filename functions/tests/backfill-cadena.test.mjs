import { test } from 'vitest';
import assert from 'node:assert/strict';
import { Timestamp } from 'firebase-admin/firestore';
import backfill from '../backfill-cadena.cjs';
const { eligible, fill } = backfill;
const doc = (value, date = '2026-12-08T18:00:00Z') => ({
  exists: true,
  createTime: Timestamp.fromDate(new Date(date)),
  get: () => value,
  ref: {},
});
test('solo completa valores vacíos anteriores al corte', () => {
  for (const value of [undefined, null, '', '  '])
    assert.ok(eligible(doc(value), 'cadena'));
  for (const value of ['Soriana', 'Liverpool', 123])
    assert.equal(eligible(doc(value), 'cadena'), false);
  assert.equal(eligible(doc(null, '2026-12-09T00:00:00Z'), 'cadena'), false);
  assert.equal(eligible({ exists: false }, 'cadena'), false);
});
test('revalida al escribir y permite reintentar sin pisar cambios', async () => {
  let stored;
  let writes = 0;
  const page = {
    get: async () => ({ empty: false, size: 1, docs: [doc(undefined)] }),
    startAfter: () => ({ get: async () => ({ empty: true }) }),
  };
  const db = {
    collection: () => ({ orderBy: () => ({ limit: () => page }) }),
    runTransaction: (cb) =>
      cb({
        get: async () => doc(stored),
        update: (_ref, field, value) => {
          assert.equal(field, 'metadata.cadena');
          stored = value;
          writes++;
        },
      }),
  };
  assert.equal(await fill(db, 'screens', 'metadata.cadena', 'Liverpool'), 1);
  assert.equal(stored, 'Liverpool');
  stored = 'Otro retailer';
  assert.equal(await fill(db, 'screens', 'metadata.cadena', 'Liverpool'), 0);
  assert.equal(stored, 'Otro retailer');
  assert.equal(writes, 1);
});
