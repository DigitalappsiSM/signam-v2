import { httpsCallable } from 'firebase/functions';
import {
  collection,
  doc,
  getDocs,
  runTransaction,
  writeBatch,
} from 'firebase/firestore';
import {
  GRASSFISH_IMPORT_LIMIT,
  type GrassfishPlayer,
} from '@/domain/grassfish';
import { getFirebase } from './firebase';

const COLLECTION = 'grassfishPlayers';

function database() {
  const firebase = getFirebase();
  if (!firebase) throw new Error('Firebase no está configurado.');
  return firebase.db;
}

export async function listGrassfishPlayers(): Promise<GrassfishPlayer[]> {
  const snapshot = await getDocs(collection(database(), COLLECTION));
  return snapshot.docs
    .map((entry) => entry.data() as GrassfishPlayer)
    .sort((a, b) => a.name.localeCompare(b.name, 'es'));
}

export async function saveGrassfishPlayers(
  players: readonly GrassfishPlayer[],
) {
  if (players.length > GRASSFISH_IMPORT_LIMIT) {
    throw new Error('El archivo excede el límite de la importación.');
  }
  const db = database();
  const batch = writeBatch(db);
  for (const player of players) {
    batch.set(doc(db, COLLECTION, player.boxId), player, { merge: true });
  }
  await batch.commit();
}

export async function saveGrassfishPlayer(
  player: GrassfishPlayer,
  isEdit: boolean,
) {
  const db = database();
  const ref = doc(db, COLLECTION, player.boxId);
  const cameras = [
    player.camera1?.locationId,
    player.camera2?.locationId,
  ].filter((id) => id != null);
  const players = cameras.length ? await listGrassfishPlayers() : [];
  if (
    players.some(
      (other) =>
        other.boxId !== player.boxId &&
        [other.camera1?.locationId, other.camera2?.locationId].some(
          (id) => id != null && cameras.includes(id),
        ),
    )
  ) {
    throw new Error('Uno de los Location ID ya está vinculado a otro player.');
  }
  await runTransaction(db, async (transaction) => {
    const existing = await transaction.get(ref);
    if (existing.exists() && !isEdit)
      throw new Error(
        'Este Box-ID ya existe. Edita ese player desde el catálogo.',
      );
    if (!existing.exists() && isEdit)
      throw new Error('El player ya no está disponible.');
    transaction.set(ref, player);
  });
}

export async function validateChedrauiLocations(locationIds: number[]) {
  const firebase = getFirebase();
  if (!firebase) throw new Error('Firebase no está configurado.');
  const validate = httpsCallable<
    { locationIds: number[] },
    { missingLocationIds: number[] }
  >(firebase.functions, 'quividi-validateChedrauiLocations');
  const result = await validate({ locationIds });
  return result.data.missingLocationIds;
}
