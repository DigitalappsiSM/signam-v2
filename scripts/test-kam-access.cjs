// Run only with the demo Auth, Firestore and Storage emulators.
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const backend = createRequire(require.resolve('../functions/package.json'));
const { initializeApp } = backend('firebase-admin/app');
const { getAuth } = backend('firebase-admin/auth');
const { getFirestore } = backend('firebase-admin/firestore');
const { test } = require('node:test');
const fs = require('node:fs');
const {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
} = require('@firebase/rules-unit-testing');
const { ref, uploadString } = require('firebase/storage');
const projectId = 'demo-signam-kam';

test('dos identidades consultan campañas existentes únicamente con su vínculo verificado', async () => {
  for (const key of [
    'FIREBASE_AUTH_EMULATOR_HOST',
    'FIRESTORE_EMULATOR_HOST',
    'FIREBASE_STORAGE_EMULATOR_HOST',
  ]) {
    assert.match(process.env[key] ?? '', /^(127\.0\.0\.1|localhost):\d+$/);
  }
  initializeApp({ projectId });
  const { bind, campaigns } = require('../functions/lib/kam');
  const auth = getAuth(),
    db = getFirestore();
  const request = (uid, role, data = {}) => ({
    auth: {
      uid,
      token: { role, email: uid + '@example.test', email_verified: true },
    },
    data,
  });
  for (const [uid, role] of [
    ['admin', 'admin'],
    ['ana', 'kam'],
    ['bea', 'kam'],
    ['viewer', 'viewer'],
  ]) {
    await auth.createUser({
      uid,
      email: uid + '@example.test',
      emailVerified: true,
    });
    await auth.setCustomUserClaims(uid, { role });
  }
  const assign = (uid, name) =>
    bind.run(
      request('admin', 'admin', { uid, email: uid + '@example.test', name }),
    );
  for (const [id, number, seller] of [
    ['20', '26801', 'Ana'],
    ['50', '26801', 'Ana'],
    ['60', '26912', 'Bea'],
    ['70', '26920', ''],
  ]) {
    const shared = {
      campaignNumber: number,
      active: true,
      retailerCode: 'CHEDRAUI',
    };
    await db
      .doc('digitalPlacementRows/' + id)
      .set({ ...shared, lineNumber: id, sourceFields: { Comercial: seller } });
    await db.doc('digitalOperationalItems/' + id).set({
      ...shared,
      placementRowIds: [id],
      retailerLabel: 'Chedraui',
      supportCode: 'MUPI',
      supportLabel: 'Mupi digital',
      client: 'Cliente',
      advertiser: 'Marca',
      product: 'Producto',
      periodLabel: 'C26',
      periodStart: '2026-12-15',
      periodEnd: '2026-12-28',
      creativityId: '66844',
    });
  }
  const list = async (uid, data) =>
    (await campaigns.run(request(uid, 'kam', data))).campaigns;
  assert.deepEqual(await list('ana'), []);
  await assign('ana', 'Ana');
  await assert.rejects(assign('bea', 'Ana'), { code: 'already-exists' });
  await assign('bea', 'Bea');
  const [a, b] = await Promise.all([list('ana'), list('bea')]);
  assert.deepEqual(
    a.map((c) => c.number),
    ['26801'],
  );
  assert.equal(a[0].lines.length, 2);
  assert.deepEqual(
    b.map((c) => c.number),
    ['26912'],
  );
  assert.deepEqual(await list('ana', { id: a[0].id }), a);
  await assert.rejects(list('bea', { id: a[0].id }), { code: 'not-found' });
  await assert.rejects(list('ana', { id: b[0].id }), { code: 'not-found' });
  const admin = async (data) =>
    (await campaigns.run(request('admin', 'admin', data))).campaigns;
  const all = await admin();
  assert.deepEqual(
    all.map((card) => [card.number, card.commercials]),
    [
      ['26801', ['Ana']],
      ['26912', ['Bea']],
      ['26920', ['']],
    ],
  );
  assert.equal((await admin({ id: b[0].id }))[0].number, '26912');
  await assert.rejects(campaigns.run(request('viewer', 'viewer')), {
    code: 'permission-denied',
  });
  await assert.rejects(campaigns.run(request('bea', 'admin')), {
    code: 'permission-denied',
  });
  await auth.updateUser('ana', { emailVerified: false });
  await assert.rejects(list('ana'), { code: 'permission-denied' });
  await assign('bea', '');
  assert.deepEqual(await list('bea'), []);
  const env = await initializeTestEnvironment({
    projectId,
    storage: {
      host: '127.0.0.1',
      port: 9199,
      rules: fs.readFileSync('storage.rules', 'utf8'),
    },
  });
  try {
    const upload = (uid, role) =>
      uploadString(
        ref(
          env.authenticatedContext(uid, { role }).storage(),
          'imports/test/' + uid + '.xlsx',
        ),
        'test',
      );
    await assertSucceeds(upload('admin', 'admin'));
    await assertFails(upload('bea', 'kam'));
    await db.doc('users/ana').set({ role: 'kam' });
    await assertFails(upload('ana', 'admin'));
  } finally {
    await env.cleanup();
  }
});
