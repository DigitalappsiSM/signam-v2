// Carga histórica solicitada el 8 de diciembre de 2026 (hora de México).
const { initializeApp, cert } = require('firebase-admin/app');
const { getFirestore, FieldPath, Timestamp } = require('firebase-admin/firestore');
const cutoff = Timestamp.fromDate(new Date('2026-12-08T19:35:50Z'));

function eligible(doc, field) {
  if (!doc.exists || doc.createTime.toMillis() > cutoff.toMillis()) return false;
  const value = doc.get(field);
  return value == null || (typeof value === 'string' && !value.trim());
}

async function fill(db, collection, field, value) {
  let cursor;
  let updated = 0;
  const page = db.collection(collection).orderBy(FieldPath.documentId()).limit(250);
  while (true) {
    const snapshot = await (cursor ? page.startAfter(cursor) : page).get();
    if (snapshot.empty) break;
    for (const doc of snapshot.docs) {
      if (!eligible(doc, field)) continue;
      const changed = await db.runTransaction(async tx => {
        const current = await tx.get(doc.ref);
        if (!eligible(current, field)) return false;
        tx.update(doc.ref, field, value);
        return true;
      });
      if (changed) updated++;
    }
    cursor = snapshot.docs[snapshot.size - 1];
  }
  return updated;
}

if (require.main === module) {
  (async () => {
    const projectId = 'signam-v2-prod';
    const service = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
    if (service.project_id !== projectId) throw new Error('Proyecto de despliegue incorrecto.');
    initializeApp({ projectId, credential: cert(service) });
    const db = getFirestore();
    for (const [collection, field, value] of [
      ['screens', 'metadata.cadena', 'Liverpool'],
      ['grassfishPlayers', 'cadena', 'Chedraui'],
    ]) {
      const count = await fill(db, collection, field, value);
      console.log(collection + ': ' + count + ' registros actualizados a ' + value);
    }
  })().catch(error => {
    console.error('Falló la carga de cadenas.', error.code ?? error.name);
    process.exitCode = 1;
  });
}
module.exports = { eligible, fill };
