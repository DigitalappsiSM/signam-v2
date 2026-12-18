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
const { ref, uploadString, getBytes } = require('firebase/storage');
const projectId = 'demo-signam-kam';

test('una KAM sin verificar el correo accede solo a las campañas y PDF de su vínculo de Ekon', async () => {
  for (const key of [
    'FIREBASE_AUTH_EMULATOR_HOST',
    'FIRESTORE_EMULATOR_HOST',
    'FIREBASE_STORAGE_EMULATOR_HOST',
  ]) {
    assert.match(process.env[key] ?? '', /^(127\.0\.0\.1|localhost):\d+$/);
  }
  initializeApp({ projectId, storageBucket: projectId + '.appspot.com' });
  const {
    bind,
    campaigns,
    downloadPdf,
    downloadAudit,
  } = require('../functions/lib/kam');
  const auth = getAuth(),
    db = getFirestore();
  const request = (uid, role, data = {}) => ({
    auth: {
      uid,
      token: {
        role,
        email: uid + '@example.test',
        email_verified: uid !== 'ana',
      },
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
      emailVerified: uid !== 'ana',
    });
    await auth.setCustomUserClaims(uid, { role });
  }
  const assign = (uid, name) =>
    bind.run(
      request('admin', 'admin', { uid, email: uid + '@example.test', name }),
    );
  for (const [
    id,
    number,
    seller,
    supportCode = 'MUPI_DIGITAL',
    retailerCode = 'CHEDRAUI',
  ] of [
    ['20', '26801', 'Ana'],
    ['50', '26801', 'Ana'],
    ['60', '26912', 'Bea'],
    ['70', '26920', ''],
    ['80', '26801', 'Otro comercial', 'COPETE_DIGITAL'],
    ['90', '26930', 'Ana', 'MUPI_DIGITAL', 'OTRA_CADENA'],
  ]) {
    const shared = {
      campaignNumber: number,
      active: true,
      retailerCode,
      supportCode,
    };
    await db
      .doc('digitalPlacementRows/' + id)
      .set({ ...shared, lineNumber: id, sourceFields: { Comercial: seller } });
    await db.doc('digitalOperationalItems/' + id).set({
      ...shared,
      placementRowIds: [id],
      retailerLabel: 'Chedraui',
      supportLabel: 'Mupi digital',
      client: 'Cliente',
      advertiser: 'Marca',
      product: 'Producto',
      periodLabel: 'C26',
      periodStart: '2026-11-17',
      periodEnd: '2026-11-30',
      creativityId: '66844',
    });
  }
  const list = async (uid, data) =>
    (await campaigns.run(request(uid, 'kam', data))).campaigns;
  assert.deepEqual(await list('ana'), []);
  await assert.rejects(
    bind.run(
      request('admin', 'admin', {
        uid: 'ana',
        email: 'bea@example.test',
        name: 'Ana',
      }),
    ),
    { code: 'failed-precondition' },
  );
  await assign('ana', 'Ana');
  await assert.rejects(assign('bea', 'Ana'), { code: 'already-exists' });
  await assign('bea', 'Bea');
  const [a, b] = await Promise.all([list('ana'), list('bea')]);
  assert.deepEqual(
    a.map((c) => c.number),
    ['26801'],
  );
  assert.equal(a[0].lines, undefined);
  assert.deepEqual(
    b.map((c) => c.number),
    ['26912'],
  );
  assert.deepEqual(await list('ana', { id: a[0].id }), a);
  await assert.rejects(list('bea', { id: a[0].id }), { code: 'not-found' });
  await assert.rejects(list('ana', { id: b[0].id }), { code: 'not-found' });
  const { digest } = require('../functions/lib/kam/campaigns');
  const copete = digest(
    JSON.stringify([
      'CHEDRAUI',
      'COPETE_DIGITAL',
      '26801',
      'CLIENTE',
      '2026-11-17',
      '2026-11-30',
      '66844',
      null,
    ]),
  );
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
  await assert.rejects(admin({ id: copete }), { code: 'not-found' });
  await assert.rejects(campaigns.run(request('viewer', 'viewer')), {
    code: 'permission-denied',
  });
  await assert.rejects(campaigns.run(request('bea', 'admin')), {
    code: 'permission-denied',
  });
  const boxes = [
    '233',
    '236',
    '237',
    '239',
    '241',
    '154',
    '147',
    '242',
    '243',
    '135',
    '234',
    '177',
    '098',
    '270',
    '842',
  ];
  await Promise.all(
    boxes.map((box, index) =>
      db.doc('grassfishPlayers/CHOUT' + box).set({
        boxId: 'CHOUT' + box,
        cadena: 'Chedraui',
        name: 'CH OUT Sucursal ' + box,
        camera1: index < 10 ? { locationId: 100 + index } : null,
      }),
    ),
  );
  const quividi = require('../functions/lib/quividi/exportClient');
  let exports = 0;
  quividi.fetchQuividiLocations = async (network) => {
    assert.equal(network, 3365);
    return Array.from({ length: 10 }, (_, index) => ({ id: 100 + index }));
  };
  quividi.fetchQuividiExport = async (
    params,
    _source,
    _read,
    persist,
    _operational,
    network,
  ) => {
    assert.equal(network, 3365);
    assert.equal(params.locations, '100,101,102,103,104,105,106,107,108,109');
    exports++;
    const payload = {
      state: 'finished',
      data: Array.from({ length: 10 }, (_, index) => ({
        location_id: 100 + index,
        period_start:
          params.start.slice(0, 10) +
          (params.time_resolution === '1h' ? 'T06:00:00' : 'T00:00:00'),
        duration: 3600,
        ots_count: 150,
        watcher_count: 50,
        gender: 1,
        age_category: 3,
      })),
    };
    await persist(payload);
    return payload;
  };
  const pdf = (uid, role, id) => downloadPdf.run(request(uid, role, { id }));
  const ana = await pdf('ana', 'kam', a[0].id);
  const administrator = await pdf('admin', 'admin', a[0].id);
  for (const result of [ana, administrator]) {
    assert.deepEqual(Object.keys(result), ['pdf']);
    const bytes = Buffer.from(result.pdf, 'base64');
    assert.equal(bytes.subarray(0, 5).toString('ascii'), '%PDF-');
    assert.ok(bytes.includes(Buffer.from('/Count 6')));
  }
  const { xlsx } = await downloadAudit.run(
    request('admin', 'admin', { id: a[0].id }),
  );
  const { Workbook } = backend('exceljs');
  const workbook = new Workbook();
  await workbook.xlsx.load(Buffer.from(xlsx, 'base64'));
  assert.deepEqual(
    workbook.worksheets.map(({ name }) => name),
    ['Medición real', 'Ajustes y conciliación'],
  );
  const readings = workbook.worksheets[0];
  const audit = workbook.worksheets[1];
  const raw = readings
    .getColumn(6)
    .values.slice(7)
    .reduce((sum, value) => sum + value, 0);
  const [measured, duplicated, filled, extrapolated, total] = audit
    .getColumn(2)
    .values.slice(6, 11);
  assert.equal(measured, raw);
  assert.ok(duplicated > 0 && filled > 0 && extrapolated > 0);
  assert.ok(
    Math.abs(measured + duplicated + filled + extrapolated - total) < 0.01,
  );
  await assert.rejects(
    downloadAudit.run(request('ana', 'kam', { id: a[0].id })),
    { code: 'permission-denied' },
  );
  assert.ok(exports >= 4);
  const exportsAfterAllowedDownloads = exports;
  await assert.rejects(pdf('bea', 'kam', a[0].id), { code: 'not-found' });
  await assert.rejects(pdf('ana', 'kam', b[0].id), { code: 'not-found' });
  await assert.rejects(pdf('admin', 'admin', copete), { code: 'not-found' });
  await assert.rejects(pdf('viewer', 'viewer', a[0].id), {
    code: 'permission-denied',
  });
  assert.equal(exports, exportsAfterAllowedDownloads);
  await auth.updateUser('ana', { email: 'ana-nuevo@example.test' });
  await assert.rejects(list('ana'), { code: 'permission-denied' });
  const updatedRequest = request('ana', 'kam', { id: a[0].id });
  updatedRequest.auth.token.email = 'ana-nuevo@example.test';
  assert.deepEqual(
    (await campaigns.run({ ...updatedRequest, data: {} })).campaigns,
    [],
  );
  await assert.rejects(downloadPdf.run(updatedRequest), { code: 'not-found' });
  await auth.updateUser('ana', { disabled: true });
  await assert.rejects(downloadPdf.run(updatedRequest), {
    code: 'permission-denied',
  });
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
    await assertFails(
      getBytes(
        ref(
          env.authenticatedContext('admin', { role: 'admin' }).storage(),
          'kam-audience-cache/3365/raw.json.gz',
        ),
      ),
    );
    await assertFails(upload('bea', 'kam'));
    await assertFails(upload('carla', 'commercial'));
    await assertSucceeds(upload('dora', 'viewer'));
  } finally {
    await env.cleanup();
  }
});
