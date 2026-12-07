import { collection, doc, getDocs, runTransaction } from 'firebase/firestore';
import { getFirebase } from './firebase';
import type { DigitalOperationalItem } from '@/domain/digital-operations';
const NAME = 'digitalOperationalItems';
function database() {
  const fb = getFirebase();
  if (!fb) throw new Error('Firebase no está configurado.');
  return fb.db;
}
export async function listDigitalOperationalItems() {
  const s = await getDocs(collection(database(), NAME));
  return s.docs.map(
    (d) => ({ id: d.id, ...d.data() }) as DigitalOperationalItem,
  );
}
export async function saveDigitalOperationalItems(
  items: readonly DigitalOperationalItem[],
) {
  const db = database();
  await Promise.all(
    items.map(({ id, ...data }) =>
      runTransaction(db, async (tx) => {
        const ref = doc(db, NAME, id);
        const current = await tx.get(ref);
        tx.set(
          ref,
          {
            ...data,
            firstBatchId: current.exists()
              ? current.data().firstBatchId
              : data.firstBatchId,
          },
          { merge: true },
        );
      }),
    ),
  );
}
