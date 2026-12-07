import {
  collection,
  doc,
  getDocs,
  runTransaction,
  setDoc,
} from 'firebase/firestore';
import { getFirebase } from './firebase';
import {
  initialDigitalProfiles,
  type Actor,
  type DigitalSupportProfile,
} from '@/domain/digital-operations';
const NAME = 'digitalSupportCatalog';
function database() {
  const fb = getFirebase();
  if (!fb) throw new Error('Firebase no está configurado.');
  return fb.db;
}
export async function listDigitalProfiles() {
  const snapshot = await getDocs(collection(database(), NAME));
  return snapshot.docs.map(
    (item) => ({ id: item.id, ...item.data() }) as DigitalSupportProfile,
  );
}
export async function seedDigitalProfiles(actor: Actor) {
  const existing = await listDigitalProfiles();
  const db = database();
  const missing = initialDigitalProfiles(actor).filter(
    (profile) =>
      !existing.some(
        (current) =>
          current.id === profile.id ||
          (current.retailerCode === profile.retailerCode &&
            current.supportCode === profile.supportCode),
      ),
  );
  await Promise.all(
    missing.map(({ id, ...data }) =>
      runTransaction(db, async (tx) => {
        const ref = doc(db, NAME, id);
        if (!(await tx.get(ref)).exists()) tx.set(ref, data);
      }),
    ),
  );
  return listDigitalProfiles();
}
export async function saveDigitalProfile(
  profile: DigitalSupportProfile,
  actor: Actor,
) {
  const now = Date.now();
  await setDoc(doc(database(), NAME, profile.id), {
    ...profile,
    updatedAt: now,
    updatedByUid: actor.uid,
    updatedByEmail: actor.email,
  });
}
