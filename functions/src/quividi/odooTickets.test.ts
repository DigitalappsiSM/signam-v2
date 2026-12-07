import type { Firestore } from 'firebase-admin/firestore';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeFirestore } from '../../tests/firestore';
import {
  CAMERA_TICKET_STATE_COLLECTION,
  createManualCameraTicket,
  reconcileAutomaticCameraTickets,
  recoveryTicketId,
  type CameraTicketStateDoc,
  type TicketHealthEvaluation,
} from './odooTickets';

function ticket(
  over: Partial<CameraTicketStateDoc> = {},
): Partial<CameraTicketStateDoc> {
  return {
    ticketId: 18501,
    ticketStatus: 'recovery_notified',
    incidentStartedDate: '2026-10-01',
    ...over,
  };
}

describe('recoveryTicketId', () => {
  it('devuelve el ticket cuando corresponde a la misma incidencia', () => {
    expect(recoveryTicketId(ticket(), '2026-10-01')).toBe(18501);
    expect(
      recoveryTicketId(ticket({ ticketStatus: 'created' }), '2026-10-01'),
    ).toBe(18501);
  });

  it('no liga el ticket de otra incidencia del mismo punto', () => {
    expect(recoveryTicketId(ticket(), '2026-09-01')).toBeNull();
  });

  it('no liga tickets sin crear o sin estado', () => {
    expect(recoveryTicketId(undefined, '2026-10-01')).toBeNull();
    expect(
      recoveryTicketId(ticket({ ticketStatus: 'error' }), '2026-10-01'),
    ).toBeNull();
    expect(
      recoveryTicketId(ticket({ ticketId: null }), '2026-10-01'),
    ).toBeNull();
    expect(recoveryTicketId(ticket(), '')).toBeNull();
  });
});

const point = 'LIV-103-MUPI-P1';
const statePath = CAMERA_TICKET_STATE_COLLECTION + '/' + point;
const now = Date.parse('2026-12-07T15:00:00Z');
const evaluation: TicketHealthEvaluation = {
  locationId: 42,
  currentStatus: 'no_ots',
  latestDate: '2026-12-06',
  incidentStartDate: '2026-12-06',
};
const screens = [
  {
    original: { 'Numero de Tienda': '103', 'Nombre de tienda': 'Prueba' },
    metadata: { quividiLocationId: 42, measurementPointId: point },
  },
];
const subject = '[CAMARAS][' + point + '][2026-12-06] Incidencia Quividi';
const inProgress: [number, string] = [3, 'En progreso'];

interface SampleTicket {
  id: number;
  name: string;
  description?: string;
  stage_id: [number, string];
  close_date: string | false;
}

function closedTicket(close_date: string, name = subject): SampleTicket {
  return { id: 4296, name, stage_id: [4, 'Resuelto'], close_date };
}

function setup(
  initialTickets: SampleTicket[],
  previous: Partial<CameraTicketStateDoc> = {},
) {
  let clock = now;
  vi.spyOn(Date, 'now').mockImplementation(() => clock);
  const firestore = fakeFirestore({
    [statePath]: ticket({ ticketId: 4296, ...previous }),
  });
  const db = firestore as unknown as Firestore;
  const tickets = [...initialTickets];
  const writes: Record<string, unknown>[] = [];
  const notes: Record<string, unknown>[] = [];
  const creates: Array<{ name: string; description: string }> = [];
  const failure = { read: false, create: false, reopen: false };

  vi.stubGlobal('fetch', async (url: string, options: RequestInit) => {
    const args = JSON.parse(String(options.body));
    const unavailable = () => Response.json({}, { status: 503 });
    if (url.endsWith('/helpdesk.ticket/search_read')) {
      expect(args.domain[0]).toEqual(['team_id', '=', 6]);
      return failure.read ? unavailable() : Response.json(tickets);
    }
    if (url.endsWith('/helpdesk.stage/search_read')) {
      return Response.json([
        {
          id: 2,
          name: 'En espera de permiso de acceso',
          team_ids: [6],
          fold: false,
        },
        { id: 3, name: 'En progreso', team_ids: [6], fold: false },
        { id: 4, name: 'Resuelto', team_ids: [6], fold: true },
        { id: 5, name: 'Validado por operaciones', team_ids: [6], fold: true },
      ]);
    }
    if (url.endsWith('/helpdesk.ticket/write')) {
      writes.push(args);
      const target = tickets.find((item) => item.id === args.ids[0])!;
      target.stage_id = inProgress;
      return failure.reopen ? unavailable() : Response.json(true);
    }
    if (url.endsWith('/helpdesk.ticket/message_post')) {
      notes.push(args);
      return Response.json(1);
    }
    if (url.endsWith('/res.partner/search_read')) {
      return Response.json([{ id: 103, name: '103 - Prueba' }]);
    }
    if (url.endsWith('/helpdesk.tag/search_read')) {
      return Response.json([{ id: 9 }]);
    }
    expect(url).toMatch(/helpdesk\.ticket\/create$/);
    const created = args.vals_list[0];
    creates.push(created);
    tickets.unshift({
      id: 5000,
      name: created.name,
      stage_id: inProgress,
      close_date: false,
    });
    return failure.create ? unavailable() : Response.json([5000]);
  });

  return {
    writes,
    notes,
    creates,
    failure,
    state: () => firestore.documents.get(statePath),
    advance: (ms: number) => {
      clock += ms;
    },
    automatic: (current = evaluation) =>
      reconcileAutomaticCameraTickets(
        db,
        'test',
        [current],
        screens,
        Date.now(),
      ),
    manual: () =>
      createManualCameraTicket(
        db,
        'test',
        { ...evaluation, currentStatus: 'no_measurement' },
        screens,
        Date.now(),
      ),
  };
}

describe('conciliación de tickets de cámaras Liverpool', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('reabre el último ticket 1 segundo antes de 120 horas y registra la recaída una vez', async () => {
    const sync = setup([closedTicket('2026-12-02 15:00:01')]);

    await expect(sync.automatic()).resolves.toEqual({
      created: 0,
      recovered: 0,
      errors: 0,
    });
    await sync.automatic();

    expect(sync.writes).toEqual([{ ids: [4296], vals: { stage_id: 3 } }]);
    expect(sync.notes).toHaveLength(1);
    expect(sync.notes[0]?.body).toContain('2026-12-06: Sin OTS');
    expect(sync.creates).toHaveLength(0);
    expect(sync.state()).toMatchObject({
      ticketStatus: 'created',
      ticketId: 4296,
    });
  });

  it.each(['2026-12-02 15:00:00', '2026-10-20 16:28:00'])(
    'crea un folio a partir de 120 horas desde el cierre de Odoo (%s)',
    async (closeDate) => {
      const sync = setup([closedTicket(closeDate)], {
        recoveryNotifiedAt: now - 60_000,
      });
      await expect(sync.automatic()).resolves.toMatchObject({ created: 1 });
      await sync.automatic();

      expect(sync.writes).toHaveLength(0);
      expect(sync.creates).toHaveLength(1);
      expect(sync.creates[0]?.name).toBe(subject + ' [reincidencia #4296]');
      expect(sync.creates[0]?.description).toContain(
        'Ticket anterior del punto: #4296',
      );
      expect(sync.state()).toMatchObject({
        ticketStatus: 'created',
        ticketId: 5000,
      });
    },
  );

  it('adopta el ticket abierto del mismo punto y conserva su etapa de espera', async () => {
    const waiting: SampleTicket = {
      id: 4281,
      name: 'Soporte: Cámara',
      description: '<p>Punto SIGNAM: ' + point + '</p>',
      stage_id: [2, 'En espera de permiso de acceso'],
      close_date: false,
    };
    const sync = setup([
      {
        ...waiting,
        id: 4282,
        description: '<p>Punto SIGNAM: ' + point + '0</p>',
      },
      waiting,
      closedTicket('2026-12-05 15:00:00'),
    ]);

    await sync.automatic();

    expect(sync.state()).toMatchObject({ ticketId: 4281 });
    expect(sync.writes).toHaveLength(0);
    expect(sync.creates).toHaveLength(0);
  });

  it('detecta un cierre de operación sin reabrir hasta que se solicite gestión manual', async () => {
    const sync = setup(
      [
        {
          ...closedTicket('2026-12-04 15:00:00'),
          stage_id: [5, 'Validado por operaciones'],
        },
      ],
      { ticketStatus: 'created' },
    );

    await sync.automatic({ ...evaluation, currentStatus: 'no_measurement' });
    expect(sync.state()).toMatchObject({
      ticketStatus: 'closed',
      ticketId: 4296,
    });
    expect(sync.writes).toHaveLength(0);
    await expect(sync.manual()).resolves.toBe(4296);
    expect(sync.writes).toHaveLength(1);
  });

  it('no escribe si Odoo falla al consultar y puede reintentar', async () => {
    const sync = setup([closedTicket('2026-10-20 16:28:00')]);
    sync.failure.read = true;
    await expect(sync.automatic()).resolves.toMatchObject({ errors: 1 });
    expect(sync.creates).toHaveLength(0);
    expect(sync.state()).toMatchObject({
      lastError: expect.stringContaining('HTTP 503'),
    });

    sync.failure.read = false;
    await expect(sync.automatic()).resolves.toMatchObject({ created: 1 });
  });

  it('tras una respuesta de alta ambigua verifica Odoo y evita duplicados incluso en paralelo', async () => {
    const sync = setup([closedTicket('2026-10-20 16:28:00')]);
    sync.failure.create = true;
    await Promise.all([sync.automatic(), sync.automatic()]);
    expect(sync.creates).toHaveLength(1);
    const blocked = await sync.automatic();
    expect(blocked).toEqual({ created: 0, recovered: 0, errors: 0 });
    expect(sync.state()).toMatchObject({
      ticketId: 4296,
      claim: expect.any(Object),
    });

    sync.advance(4 * 60 * 1000);
    await sync.automatic();

    expect(sync.creates).toHaveLength(1);
    expect(sync.state()).toMatchObject({ ticketId: 5000, claim: null });
  });

  it('recupera la nota pendiente si Odoo aplicó la reapertura y perdió la respuesta', async () => {
    const sync = setup([closedTicket('2026-12-05 15:00:00')]);
    sync.failure.reopen = true;
    await expect(sync.automatic()).resolves.toMatchObject({ errors: 1 });
    await sync.automatic();
    expect(sync.writes).toHaveLength(1);
    expect(sync.notes).toHaveLength(1);
    expect(sync.state()).toMatchObject({
      ticketStatus: 'created',
      pendingReopenNote: null,
    });
  });

  it('recupera la nota de reapertura aunque la cámara ya haya recuperado la medición', async () => {
    const sync = setup([closedTicket('2026-12-05 15:00:00')]);
    sync.failure.reopen = true;
    await expect(sync.automatic()).resolves.toMatchObject({ errors: 1 });

    await expect(
      sync.automatic({
        ...evaluation,
        currentStatus: 'normal',
        latestDate: '2026-12-07',
        incidentStartDate: null,
      }),
    ).resolves.toMatchObject({ recovered: 1 });
    expect(sync.notes.map((note) => note.body)).toEqual([
      expect.stringContaining('SIGNAM reabrió'),
      expect.stringContaining('SIGNAM detectó recuperación'),
    ]);
    expect(sync.state()).toMatchObject({
      ticketId: 4296,
      ticketStatus: 'recovery_notified',
      incidentStartedDate: '2026-12-06',
      pendingReopenNote: null,
    });
  });
});
