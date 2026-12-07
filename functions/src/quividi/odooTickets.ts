import { randomUUID } from 'node:crypto';
import type { Firestore } from 'firebase-admin/firestore';
import {
  isCancelledStage,
  isClosedStage,
  labeled,
  normalized,
  plainHtml,
  relation,
} from '../odoo/analysis';
import type { ScreenDoc } from './effectiveScope';

export const CAMERA_TICKET_STATE_COLLECTION = 'quividiCameraTicketState';

export type TicketOperationalHealth =
  'normal' | 'no_measurement' | 'partial_measurement' | 'no_ots';

export interface TicketHealthEvaluation {
  locationId: number;
  currentStatus: TicketOperationalHealth;
  latestDate: string;
  incidentStartDate: string | null;
}

export type CameraTicketStatus =
  'creating' | 'created' | 'recovery_notified' | 'closed' | 'error';

export interface CameraPointBinding {
  measurementPointId: string;
  measurementPointCode: string;
  locationId: number;
  storeNumber: string;
  storeName: string;
  support: string;
}

export interface CameraTicketStateDoc {
  schemaVersion: 1;
  measurementPointId: string;
  measurementPointCode: string;
  locationId: number;
  storeNumber: string;
  storeName: string;
  support: string;
  ticketId: number | null;
  ticketStatus: CameraTicketStatus;
  creationMode: 'automatic' | 'manual';
  incidentStartedDate: string;
  ticketSubject: string;
  lastError: string | null;
  createdAt: number;
  updatedAt: number;
  recoveryNotifiedAt: number | null;
  lastEvaluatedDate?: string;
  claim?: { token: string; expiresAt: number } | null;
  pendingReopenNote?: {
    ticketId: number;
    startedDate: string;
    body: string;
  } | null;
}

const ODOO_BASE = 'https://in-storemedia.odoo.com';
const LIVERPOOL_PARENT_PARTNER_ID = 80;
const HELPDESK_TEAM_ID = 6;
const HELPDESK_USER_ID = 8;
const CAMERA_TAG_NAME = '[camaras]';
const REOPEN_WINDOW_MS = 5 * 24 * 60 * 60 * 1000;
const TICKET_CLAIM_MS = 4 * 60 * 1000;

/**
 * Ticket Odoo de una incidencia ya recuperada. El estado guarda un solo ticket
 * por punto de medición (el de la incidencia más reciente), así que solo se
 * devuelve cuando el inicio de la incidencia coincide: nunca se liga una
 * recuperación al ticket de otra incidencia.
 */
export function recoveryTicketId(
  ticket: Partial<CameraTicketStateDoc> | undefined,
  recoveryStartedDate: string,
): number | null {
  if (
    !ticket ||
    !recoveryStartedDate ||
    ticket.incidentStartedDate !== recoveryStartedDate ||
    (ticket.ticketStatus !== 'created' &&
      ticket.ticketStatus !== 'recovery_notified')
  ) {
    return null;
  }
  const id = ticket.ticketId;
  return typeof id === 'number' && Number.isInteger(id) && id > 0 ? id : null;
}

function validLocationId(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value > 0
    ? value
    : null;
}

export function buildCameraPointBindings(
  screens: readonly ScreenDoc[],
): Map<number, CameraPointBinding> {
  const bindings = new Map<number, CameraPointBinding>();
  const duplicates = new Set<number>();

  for (const screen of screens) {
    if (screen.metadata?.active === false) continue;
    const storeNumber = screen.original?.['Numero de Tienda']?.trim() ?? '';
    const storeName = screen.original?.['Nombre de tienda']?.trim() ?? '';
    const support = screen.metadata?.calendarSupport?.trim() ?? '';
    const slots = [
      {
        locationId: validLocationId(screen.metadata?.quividiLocationId),
        measurementPointId: screen.metadata?.measurementPointId?.trim() ?? '',
        measurementPointCode:
          screen.metadata?.measurementPointCode?.trim() ?? '',
      },
      {
        locationId: validLocationId(screen.metadata?.quividiLocationId2),
        measurementPointId: screen.metadata?.measurementPointId2?.trim() ?? '',
        measurementPointCode:
          screen.metadata?.measurementPointCode2?.trim() ?? '',
      },
    ];

    for (const slot of slots) {
      if (!slot.locationId || !slot.measurementPointId) continue;
      if (bindings.has(slot.locationId)) {
        duplicates.add(slot.locationId);
        continue;
      }
      bindings.set(slot.locationId, {
        measurementPointId: slot.measurementPointId,
        measurementPointCode: slot.measurementPointCode,
        locationId: slot.locationId,
        storeNumber,
        storeName,
        support,
      });
    }
  }

  for (const duplicate of duplicates) bindings.delete(duplicate);
  return bindings;
}

export class OdooApiError extends Error {
  constructor(
    readonly model: string,
    readonly method: string,
    readonly status: number,
    readonly reason:
      | 'odoo-auth'
      | 'odoo-access'
      | 'odoo-language'
      | 'odoo-request'
      | 'odoo-unavailable',
  ) {
    super('Odoo ' + model + '.' + method + ': HTTP ' + status);
    this.name = 'OdooApiError';
  }
}

export async function odooCall<T>(
  key: string,
  model: string,
  method: string,
  args: Record<string, unknown>,
): Promise<T> {
  const response = await fetch(ODOO_BASE + '/json/2/' + model + '/' + method, {
    method: 'POST',
    headers: {
      Authorization: 'bearer ' + key,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(args),
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) {
    // Clasifica el cuerpo dentro del servidor; nunca lo propaga ni lo registra.
    const body = ((await response.json().catch(() => ({}))) ?? {}) as {
      name?: string;
      message?: string;
    };
    const reason =
      response.status === 401
        ? 'odoo-auth'
        : response.status === 403 || body.name === 'odoo.exceptions.AccessError'
          ? 'odoo-access'
          : /invalid language code/i.test(body.message ?? '')
            ? 'odoo-language'
            : response.status >= 500 || response.status === 429
              ? 'odoo-unavailable'
              : 'odoo-request';
    throw new OdooApiError(model, method, response.status, reason);
  }
  return (await response.json()) as T;
}

function determinant(value: string): string {
  const trimmed = value.trim();
  if (!/^\d+$/.test(trimmed)) {
    throw new Error('La tienda no tiene un determinante numérico válido.');
  }
  return String(Number.parseInt(trimmed, 10)).padStart(3, '0');
}

async function resolveStorePartnerId(
  key: string,
  storeNumber: string,
): Promise<number> {
  const code = determinant(storeNumber);
  const stores = await odooCall<
    Array<{ id: number; name?: string; parent_id?: [number, string] | false }>
  >(key, 'res.partner', 'search_read', {
    domain: [['parent_id', '=', LIVERPOOL_PARENT_PARTNER_ID]],
    fields: ['id', 'name', 'parent_id'],
    limit: 200,
  });
  const matches = stores.filter((store) =>
    (store.name ?? '').trim().startsWith(code + ' - '),
  );
  if (matches.length !== 1 || !Number.isInteger(matches[0]?.id)) {
    throw new Error(
      'No se pudo resolver de forma única la sucursal Liverpool ' +
        code +
        ' en Odoo.',
    );
  }
  return matches[0]!.id;
}

async function cameraTagId(key: string): Promise<number> {
  const tags = await odooCall<Array<{ id: number; name?: string }>>(
    key,
    'helpdesk.tag',
    'search_read',
    {
      domain: [['name', '=ilike', CAMERA_TAG_NAME]],
      fields: ['id', 'name'],
      limit: 2,
    },
  );
  if (tags.length === 1 && Number.isInteger(tags[0]?.id)) return tags[0]!.id;
  if (tags.length > 1) {
    throw new Error('La etiqueta [camaras] está duplicada en Odoo.');
  }
  const created = await odooCall<number[]>(key, 'helpdesk.tag', 'create', {
    vals_list: [{ name: CAMERA_TAG_NAME }],
  });
  if (
    !Array.isArray(created) ||
    created.length !== 1 ||
    !Number.isInteger(created[0])
  ) {
    throw new Error('No fue posible crear la etiqueta [camaras] en Odoo.');
  }
  return created[0]!;
}

function ticketSubject(
  binding: CameraPointBinding,
  startedDate: string,
): string {
  return (
    '[CAMARAS][' +
    binding.measurementPointId +
    '][' +
    startedDate +
    '] Incidencia Quividi'
  );
}

function statusLabel(status: TicketOperationalHealth): string {
  switch (status) {
    case 'no_measurement':
      return 'Sin medición';
    case 'partial_measurement':
      return 'Medición parcial';
    case 'no_ots':
      return 'Sin OTS';
    default:
      return 'Normal';
  }
}

interface OdooCameraTicket {
  id: number;
  name: string;
  description?: string;
  stage_id: [number, string] | false;
  close_date: string | false;
}

async function readPointTickets(
  key: string,
  binding: CameraPointBinding,
): Promise<OdooCameraTicket[]> {
  const prefix = '[CAMARAS][' + binding.measurementPointId + ']';
  const tickets = await odooCall<OdooCameraTicket[]>(
    key,
    'helpdesk.ticket',
    'search_read',
    {
      domain: [
        ['team_id', '=', HELPDESK_TEAM_ID],
        '|',
        ['name', '=like', prefix + '%'],
        ['description', 'ilike', binding.measurementPointId],
      ],
      fields: ['id', 'name', 'description', 'stage_id', 'close_date'],
      order: 'id desc',
    },
  );

  return tickets.filter(
    (ticket) =>
      ticket.name.startsWith(prefix) ||
      labeled(plainHtml(ticket.description), 'Punto SIGNAM') ===
        binding.measurementPointId,
  );
}

function odooClosedAt(value: OdooCameraTicket['close_date']): number {
  if (!value || !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(value)) {
    return NaN;
  }
  const iso = value.replace(' ', 'T') + 'Z';
  const timestamp = Date.parse(iso);
  return Number.isFinite(timestamp) &&
    new Date(timestamp).toISOString() === iso.replace('Z', '.000Z')
    ? timestamp
    : NaN;
}

function decideCameraTicket(
  tickets: readonly OdooCameraTicket[],
  stages: readonly OdooHelpdeskStage[],
  now: number,
  preferredTicketId?: number | null,
): { action: 'reuse' | 'reopen' | 'create'; ticket: OdooCameraTicket | null } {
  const stagesById = new Map(stages.map((stage) => [stage.id, stage]));
  const open: OdooCameraTicket[] = [];
  const closed: Array<{ ticket: OdooCameraTicket; at: number }> = [];
  for (const ticket of tickets) {
    const name = relation(ticket.stage_id);
    if (isCancelledStage(name)) continue;
    const stage = ticket.stage_id && stagesById.get(ticket.stage_id[0]);
    if (isClosedStage(name) || (stage && stage.fold)) {
      closed.push({ ticket, at: odooClosedAt(ticket.close_date) });
    } else if (stage) {
      open.push(ticket);
    } else {
      throw new Error('Odoo no devolvió la etapa de un ticket del punto.');
    }
  }
  if (open.length) {
    return {
      action: 'reuse',
      ticket:
        open.find((ticket) => ticket.id === preferredTicketId) ?? open[0]!,
    };
  }

  if (closed.some(({ at }) => !Number.isFinite(at) || at > now)) {
    throw new Error(
      'Odoo no devolvió una fecha de cierre válida para el punto.',
    );
  }
  closed.sort((a, b) => b.at - a.at || b.ticket.id - a.ticket.id);
  const last = closed[0];
  if (last && now - last.at < REOPEN_WINDOW_MS) {
    return { action: 'reopen', ticket: last.ticket };
  }
  return { action: 'create', ticket: last?.ticket ?? null };
}

interface OdooHelpdeskStage {
  id: number;
  name: string;
  team_ids: number[];
  fold: boolean;
}

async function readLiverpoolStages(key: string): Promise<OdooHelpdeskStage[]> {
  return odooCall<OdooHelpdeskStage[]>(key, 'helpdesk.stage', 'search_read', {
    domain: [
      '|',
      ['team_ids', 'in', [HELPDESK_TEAM_ID]],
      ['team_ids', '=', false],
    ],
    fields: ['id', 'name', 'team_ids', 'fold'],
  });
}

function inProgressStageId(stages: readonly OdooHelpdeskStage[]): number {
  const candidates = stages.filter(
    (stage) =>
      !stage.fold &&
      /^(en progreso|en curso|in progress)$/.test(normalized(stage.name)),
  );
  const specific = candidates.filter((stage) =>
    stage.team_ids.includes(HELPDESK_TEAM_ID),
  );
  const matching = specific.length ? specific : candidates;
  if (matching.length !== 1 || !Number.isInteger(matching[0]?.id)) {
    throw new Error(
      'No se pudo resolver una etapa En progreso para Liverpool en Odoo.',
    );
  }
  return matching[0]!.id;
}

class UnconfirmedTicketCreation extends Error {}

async function createOdooTicket(
  key: string,
  binding: CameraPointBinding,
  evaluation: TicketHealthEvaluation,
  subject: string,
  previousTicketId: number | undefined,
): Promise<number> {
  const startedDate = evaluation.incidentStartDate ?? evaluation.latestDate;
  const partnerId = await resolveStorePartnerId(key, binding.storeNumber);
  const tagId = await cameraTagId(key);
  const description = [
    'Incidencia detectada por SIGNAM.',
    'Punto SIGNAM: ' + binding.measurementPointId,
    'Tienda: ' + binding.storeNumber + ' - ' + binding.storeName,
    'Soporte: ' + binding.support,
    'Location ID vigente: ' + binding.locationId,
    'Estado: ' + statusLabel(evaluation.currentStatus),
    'Desde: ' + startedDate,
    'Último día evaluado: ' + evaluation.latestDate,
    ...(previousTicketId
      ? ['Ticket anterior del punto: #' + previousTicketId]
      : []),
    '',
    'El cierre del ticket debe realizarlo el equipo técnico. SIGNAM solo notificará la recuperación.',
  ].join('\n');
  const escaped = description
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

  let created: number[];
  try {
    created = await odooCall<number[]>(key, 'helpdesk.ticket', 'create', {
      vals_list: [
        {
          name: subject,
          description: '<pre>' + escaped + '</pre>',
          team_id: HELPDESK_TEAM_ID,
          user_id: HELPDESK_USER_ID,
          priority: '3',
          partner_id: partnerId,
          tag_ids: [[6, 0, [tagId]]],
        },
      ],
    });
  } catch (reason) {
    if (
      reason instanceof OdooApiError &&
      reason.reason !== 'odoo-unavailable'
    ) {
      throw reason;
    }
    throw new UnconfirmedTicketCreation(
      'Odoo no confirmó el alta. SIGNAM verificará el folio antes de reintentar.',
    );
  }
  const ticketId =
    Array.isArray(created) && created.length === 1 ? created[0] : null;
  if (!Number.isInteger(ticketId) || (ticketId ?? 0) <= 0) {
    throw new UnconfirmedTicketCreation(
      'Odoo no devolvió un folio verificable. SIGNAM verificará el folio antes de reintentar.',
    );
  }
  return ticketId!;
}

async function postTicketNote(
  key: string,
  ticketId: number,
  body: string,
): Promise<void> {
  await odooCall(key, 'helpdesk.ticket', 'message_post', {
    ids: [ticketId],
    body,
    message_type: 'comment',
    subtype_xmlid: 'mail.mt_note',
  });
}

type TicketSyncMode = 'automatic' | 'manual' | 'check' | 'recovery';

async function syncPointTicket(
  db: Firestore,
  key: string,
  binding: CameraPointBinding,
  evaluation: TicketHealthEvaluation,
  mode: TicketSyncMode,
  now: number,
  getStages: () => Promise<OdooHelpdeskStage[]>,
): Promise<{
  ticketId?: number;
  created?: true;
  recovered?: true;
} | null> {
  const ref = db
    .collection(CAMERA_TICKET_STATE_COLLECTION)
    .doc(binding.measurementPointId);
  const token = randomUUID();
  const acquired = await db.runTransaction(async (transaction) => {
    const previous = (await transaction.get(ref)).data() as
      CameraTicketStateDoc | undefined;
    if (
      previous?.lastEvaluatedDate &&
      previous.lastEvaluatedDate > evaluation.latestDate
    ) {
      if (mode === 'manual')
        throw new Error(
          'La salud de la cámara cambió. Actualiza y vuelve a intentar.',
        );
      return null;
    }
    if (
      mode === 'recovery' &&
      previous?.ticketStatus !== 'created' &&
      !previous?.pendingReopenNote
    ) {
      return null;
    }
    if (
      mode === 'check' &&
      previous?.ticketStatus !== 'created' &&
      !previous?.pendingReopenNote &&
      !previous?.lastError
    ) {
      return null;
    }
    const claimNow = Date.now();
    if ((previous?.claim?.expiresAt ?? 0) > claimNow) {
      if (mode === 'manual')
        throw new Error('Ya se está gestionando el ticket de este punto.');
      return null;
    }
    transaction.set(
      ref,
      { claim: { token, expiresAt: claimNow + TICKET_CLAIM_MS } },
      { merge: true },
    );
    return { previous };
  });
  if (!acquired) return null;
  const { previous } = acquired;
  let statusOnError = previous?.ticketStatus ?? 'error';

  const save = async (
    changes: Partial<CameraTicketStateDoc>,
    retainClaim = false,
  ) => {
    await db.runTransaction(async (transaction) => {
      const current = (await transaction.get(ref)).data() as
        CameraTicketStateDoc | undefined;
      if (current?.claim?.token !== token) {
        throw new Error(
          'La reserva del ticket expiró durante la conciliación.',
        );
      }
      transaction.set(
        ref,
        {
          ...changes,
          claim: retainClaim ? current.claim : null,
          lastEvaluatedDate: evaluation.latestDate,
          updatedAt: Date.now(),
        },
        { merge: true },
      );
    });
  };

  try {
    if (mode === 'recovery') {
      let ticketId =
        previous?.ticketStatus === 'created' ? previous.ticketId : null;
      const pendingNote = previous?.pendingReopenNote;
      if (pendingNote) {
        const tickets = await readPointTickets(key, binding);
        const reopened = tickets.find(
          (ticket) => ticket.id === pendingNote.ticketId,
        );
        if (
          reopened &&
          decideCameraTicket([reopened], await getStages(), Date.now())
            .action === 'reuse'
        ) {
          await postTicketNote(key, reopened.id, pendingNote.body);
          ticketId = reopened.id;
          await ref.set(
            {
              ticketId,
              ticketStatus: 'created',
              ticketSubject: reopened.name,
              incidentStartedDate: pendingNote.startedDate,
              pendingReopenNote: null,
            },
            { merge: true },
          );
          statusOnError = 'created';
        } else {
          await ref.set({ pendingReopenNote: null }, { merge: true });
        }
      }
      if (!ticketId) {
        await save({});
        return null;
      }
      await postTicketNote(
        key,
        ticketId,
        `SIGNAM detectó recuperación del punto ${binding.measurementPointId} ` +
          `(Location ID vigente ${binding.locationId}) el ${evaluation.latestDate}. ` +
          'El cierre del ticket corresponde al equipo técnico.',
      );
      await save({
        ...binding,
        ticketId,
        ticketStatus: 'recovery_notified',
        recoveryNotifiedAt: now,
        lastError: null,
      });
      return { recovered: true };
    }

    const tickets = await readPointTickets(key, binding);
    const stages = tickets.length ? await getStages() : [];
    const decision = decideCameraTicket(
      tickets,
      stages,
      Date.now(),
      previous?.ticketId,
    );
    if (mode === 'check' && decision.action !== 'reuse') {
      const changes = {
        ticketStatus: 'closed',
        pendingReopenNote: null,
        lastError: null,
      } satisfies Partial<CameraTicketStateDoc>;
      await save(changes);
      return {};
    }

    const startedDate = evaluation.incidentStartDate ?? evaluation.latestDate;
    let ticketId: number;
    let subject: string;
    let pendingNote = previous?.pendingReopenNote;
    if (decision.action === 'reopen' && decision.ticket) {
      const stageId = inProgressStageId(stages);
      ticketId = decision.ticket.id;
      subject = decision.ticket.name;
      pendingNote = {
        ticketId,
        startedDate,
        body:
          `SIGNAM reabrió el ticket del punto ${binding.measurementPointId} ` +
          `por una falla detectada el ${evaluation.latestDate}: ${statusLabel(evaluation.currentStatus)}.`,
      };
      await ref.set({ pendingReopenNote: pendingNote }, { merge: true });
      const written = await odooCall<boolean>(key, 'helpdesk.ticket', 'write', {
        ids: [ticketId],
        vals: { stage_id: stageId },
      });
      if (written !== true)
        throw new Error('Odoo no confirmó la reapertura del ticket.');
    } else if (decision.action === 'reuse' && decision.ticket) {
      ticketId = decision.ticket.id;
      subject = decision.ticket.name;
    } else {
      const baseSubject = ticketSubject(binding, startedDate);
      const previousWithSameSubject = tickets.find(
        (ticket) =>
          ticket.name === baseSubject ||
          ticket.name.startsWith(baseSubject + ' [reincidencia #'),
      );
      subject = previousWithSameSubject
        ? `${baseSubject} [reincidencia #${previousWithSameSubject.id}]`
        : baseSubject;
      ticketId = await createOdooTicket(
        key,
        binding,
        evaluation,
        subject,
        decision.ticket?.id,
      );
    }

    if (pendingNote?.ticketId === ticketId) {
      await postTicketNote(key, ticketId, pendingNote.body);
    }
    const state: CameraTicketStateDoc = {
      schemaVersion: 1,
      ...binding,
      ticketId,
      ticketStatus: 'created',
      creationMode:
        mode === 'check' ? (previous?.creationMode ?? 'manual') : mode,
      incidentStartedDate: startedDate,
      ticketSubject: subject,
      lastError: null,
      createdAt:
        previous?.ticketId === ticketId ? (previous.createdAt ?? now) : now,
      updatedAt: now,
      recoveryNotifiedAt: null,
      pendingReopenNote: null,
    };
    await save(state);
    return {
      ticketId,
      ...(decision.action === 'create' ? { created: true } : {}),
    };
  } catch (reason) {
    await save(
      {
        ticketStatus: statusOnError,
        lastError:
          reason instanceof Error
            ? reason.message
            : 'No fue posible gestionar el ticket.',
      },
      reason instanceof UnconfirmedTicketCreation,
    );
    throw reason;
  }
}

export async function reconcileAutomaticCameraTickets(
  db: Firestore,
  key: string,
  evaluations: readonly TicketHealthEvaluation[],
  screens: readonly ScreenDoc[],
  now: number,
): Promise<{ created: number; recovered: number; errors: number }> {
  const bindings = buildCameraPointBindings(screens);
  const summary = { created: 0, recovered: 0, errors: 0 };
  let stageRequest: Promise<OdooHelpdeskStage[]> | undefined;
  const getStages = () => (stageRequest ??= readLiverpoolStages(key));

  for (const evaluation of evaluations) {
    const binding = bindings.get(evaluation.locationId);
    if (!binding) continue;
    const mode =
      evaluation.currentStatus === 'normal'
        ? 'recovery'
        : evaluation.currentStatus === 'no_ots'
          ? 'automatic'
          : 'check';
    try {
      const result = await syncPointTicket(
        db,
        key,
        binding,
        evaluation,
        mode,
        now,
        getStages,
      );
      if (result?.created) summary.created += 1;
      if (result?.recovered) summary.recovered += 1;
    } catch {
      summary.errors += 1;
    }
  }
  return summary;
}

export async function createManualCameraTicket(
  db: Firestore,
  key: string,
  evaluation: TicketHealthEvaluation,
  screens: readonly ScreenDoc[],
  now: number,
): Promise<number> {
  if (
    evaluation.currentStatus !== 'no_measurement' &&
    evaluation.currentStatus !== 'partial_measurement'
  ) {
    throw new Error(
      'Este estado no admite creación manual. Sin OTS se envía automáticamente.',
    );
  }
  const binding = buildCameraPointBindings(screens).get(evaluation.locationId);
  if (!binding) {
    throw new Error(
      'La cámara no tiene un Punto SIGNAM válido asociado al Location ID vigente.',
    );
  }
  const result = await syncPointTicket(
    db,
    key,
    binding,
    evaluation,
    'manual',
    now,
    () => readLiverpoolStages(key),
  );
  if (!result?.ticketId) throw new Error('Odoo no devolvió un folio válido.');
  return result.ticketId;
}
