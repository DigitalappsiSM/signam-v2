import { requireCurrentWorkspaceAccount } from '../workspaceAccess';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { logger } from 'firebase-functions';
import { audienceSecrets, generateAudiencePdf } from './audience';
import {
  onCall,
  HttpsError,
  type CallableRequest,
} from 'firebase-functions/v2/https';
import {
  audiencePeriods,
  digest,
  groupCampaigns,
  nameKey,
  ownedPlacements,
  ownership,
  seller,
  type Placement,
  type DigitalItem,
  type Tracking,
} from './campaigns';

function requireRole(request: CallableRequest, role: 'admin' | 'kam') {
  if (!request.auth || request.auth.token.role !== role) {
    throw new HttpsError('permission-denied', 'Tu cuenta no tiene acceso.');
  }
  return request.auth;
}

const RETAILER = 'CHEDRAUI';
const SUPPORT = 'MUPI_DIGITAL';
const MAX_PDF_BYTES = 5 * 1024 * 1024;

async function placements(mupiChedrauiOnly = false): Promise<Placement[]> {
  const active = getFirestore()
    .collection('digitalPlacementRows')
    .where('active', '==', true);
  const scope = mupiChedrauiOnly
    ? active
        .where('retailerCode', '==', RETAILER)
        .where('supportCode', '==', SUPPORT)
    : active;
  const snapshot = await scope
    .select(
      'retailerCode',
      'campaignNumber',
      'lineNumber',
      'commercial',
      'sourceFields.Comercial',
    )
    .get();
  return snapshot.docs.map(
    (doc) => ({ ...doc.data(), id: doc.id }) as Placement,
  );
}

export const administration = onCall(async (request) => {
  await requireCurrentWorkspaceAccount(request);
  requireRole(request, 'admin');
  const [rows, snapshot] = await Promise.all([
    placements(),
    getFirestore().collection('kamBindings').get(),
  ]);
  const bindings = snapshot.docs.map((doc) => ({
    uid: doc.id,
    name: String(doc.get('name') ?? ''),
    email: String(doc.get('email') ?? ''),
  }));
  const assigned = new Set(bindings.map((binding) => nameKey(binding.name)));
  const names = [...new Set(rows.map(seller).filter(Boolean))].sort();
  const pendingCampaigns: Array<{
    retailer: string;
    campaign: string;
    reason: string;
  }> = [];
  for (const [key, owners] of ownership(rows)) {
    const [retailer, campaign] = JSON.parse(key) as [string, string];
    const [owner] = owners;
    if (owners.size !== 1 || !owner || !assigned.has(owner)) {
      pendingCampaigns.push({
        retailer,
        campaign,
        reason:
          owners.size !== 1
            ? 'Comerciales distintos'
            : !owner
              ? 'Falta Comercial en Ekon'
              : 'Sin cuenta vinculada',
      });
    }
  }
  return { names, bindings, pendingCampaigns };
});

export const bind = onCall(async (request) => {
  await requireCurrentWorkspaceAccount(request);
  const admin = requireRole(request, 'admin');
  const { uid, name, email } = request.data ?? {};
  if (
    typeof uid !== 'string' ||
    !uid ||
    uid.includes('/') ||
    typeof name !== 'string' ||
    name.length > 200 ||
    typeof email !== 'string'
  )
    throw new HttpsError(
      'invalid-argument',
      'Revisa el nombre y la cuenta seleccionada.',
    );
  const key = nameKey(name);
  const account = key ? await getAuth().getUser(uid) : null;
  if (
    key &&
    (!account ||
      account.disabled ||
      !account.emailVerified ||
      account.customClaims?.role !== 'kam' ||
      account.email?.toLowerCase() !== email.toLowerCase())
  )
    throw new HttpsError(
      'failed-precondition',
      'Selecciona una cuenta KAM activa con correo verificado.',
    );
  const db = getFirestore();
  const ref = db.collection('kamBindings').doc(uid);
  await db.runTransaction(async (tx) => {
    const old = await tx.get(ref);
    const oldKey = old.get('nameKey') as string | undefined;
    if (key) {
      const lock = db.collection('kamNames').doc(digest(key));
      const existing = await tx.get(lock);
      if (existing.exists && existing.get('uid') !== uid)
        throw new HttpsError(
          'already-exists',
          'Ese nombre de Ekon ya está vinculado a otra cuenta.',
        );
      tx.set(lock, { uid });
      tx.set(ref, {
        name: name.trim(),
        nameKey: key,
        email: email.toLowerCase(),
        updatedBy: admin.uid,
        updatedAt: Date.now(),
      });
    } else {
      tx.delete(ref);
    }
    if (oldKey && oldKey !== key)
      tx.delete(db.collection('kamNames').doc(digest(oldKey)));
  });
  return { ok: true };
});

async function rowsForKam(request: CallableRequest): Promise<Placement[]> {
  const auth = requireRole(request, 'kam');
  const db = getFirestore();
  const [binding, current] = await Promise.all([
    db.collection('kamBindings').doc(auth.uid).get(),
    getAuth().getUser(auth.uid),
  ]);
  const email = current.email?.toLowerCase();
  if (
    !email ||
    !current.emailVerified ||
    current.disabled ||
    current.customClaims?.role !== 'kam' ||
    !auth.token.email_verified ||
    auth.token.email?.toLowerCase() !== email
  )
    throw new HttpsError(
      'permission-denied',
      'La cuenta necesita un correo verificado.',
    );
  if (!binding.exists || binding.get('email') !== email) return [];
  return ownedPlacements(await placements(true), binding.get('nameKey'));
}

async function campaignCards(request: CallableRequest) {
  const admin = request.auth?.token.role === 'admin';
  if (admin) await requireCurrentWorkspaceAccount(request);
  const id: unknown = request.data?.id;
  if (
    id !== undefined &&
    (typeof id !== 'string' || !/^[a-f0-9]{64}$/.test(id))
  )
    throw new HttpsError(
      'invalid-argument',
      'Identificador de campaña inválido.',
    );
  const db = getFirestore();
  const rows = admin ? await placements(true) : await rowsForKam(request);
  const numbers = [...new Set(rows.map((row) => row.campaignNumber))];
  const items: DigitalItem[] = [];
  const allowedIds = new Set(rows.map((row) => row.id));
  for (let i = 0; i < numbers.length; i += 30) {
    const snapshot = await db
      .collection('digitalOperationalItems')
      .where('campaignNumber', 'in', numbers.slice(i, i + 30))
      .get();
    for (const doc of snapshot.docs) {
      const item = { ...doc.data(), id: doc.id } as DigitalItem;
      if (
        doc.get('active') === true &&
        item.retailerCode === RETAILER &&
        item.supportCode === SUPPORT &&
        item.placementRowIds?.length &&
        item.placementRowIds.every((key) => allowedIds.has(key))
      )
        items.push(item);
    }
  }
  const tracking = new Map<string, Tracking>();
  for (let i = 0; admin && i < items.length; i += 100) {
    const docs = await db.getAll(
      ...items
        .slice(i, i + 100)
        .map((item) =>
          db.collection('digitalOperationalTracking').doc(item.id),
        ),
    );
    for (const doc of docs)
      if (doc.exists) tracking.set(doc.id, doc.data() as Tracking);
  }
  const cards = groupCampaigns(rows, items, tracking, admin);
  if (id !== undefined) {
    const card = cards.find((entry) => entry.id === id);
    if (!card)
      throw new HttpsError(
        'not-found',
        'Campaña no disponible para esta cuenta.',
      );
    return { admin, cards: [card], periods: audiencePeriods(card, cards) };
  }
  return { admin, cards };
}

export const campaigns = onCall(async (request) => {
  const { admin, cards } = await campaignCards(request);
  return {
    campaigns: cards.map(({ lines, ...card }) => ({
      ...card,
      ...(admin ? { lines } : {}),
    })),
  };
});

export const downloadPdf = onCall(
  { timeoutSeconds: 540, memory: '512MiB', secrets: audienceSecrets },
  async (request) => {
    if (
      typeof request.data?.id !== 'string' ||
      !/^[a-f0-9]{64}$/.test(request.data.id)
    ) {
      throw new HttpsError(
        'invalid-argument',
        'Identificador de campaña inválido.',
      );
    }
    const {
      cards: [card],
      periods,
    } = await campaignCards(request);
    try {
      const pdf = await generateAudiencePdf({
        id: card!.id,
        name:
          [card!.advertiser || card!.client, card!.product]
            .filter(Boolean)
            .join(' · ') || `Campaña ${card!.number}`,
        periods: periods ?? [],
      });
      const current = await campaignCards(request);
      if (JSON.stringify(current.periods) !== JSON.stringify(periods)) {
        throw new HttpsError(
          'failed-precondition',
          'La vigencia cambió mientras se generaba el informe. Vuelve a solicitarlo.',
        );
      }
      if (!pdf.length || pdf.length > MAX_PDF_BYTES) {
        throw new HttpsError(
          'failed-precondition',
          'El PDF excede el tamaño de descarga permitido.',
        );
      }
      return { pdf: pdf.toString('base64') };
    } catch (error) {
      if (error instanceof HttpsError) throw error;
      logger.error('Error al generar el PDF de audiencia de Chedraui', error);
      throw new HttpsError(
        'unavailable',
        'No se pudo generar el PDF de audiencia. Inténtalo de nuevo.',
      );
    }
  },
);
