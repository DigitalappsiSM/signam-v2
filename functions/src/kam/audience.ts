import { getFirestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import { HttpsError } from 'firebase-functions/v2/https';
import { gunzipSync, gzipSync } from 'node:zlib';
import { defineSecret } from 'firebase-functions/params';
import {
  CHEDRAUI_NETWORK_ID,
  fetchQuividiExport,
  fetchQuividiLocations,
  type QuividiExportPayload,
} from '../quividi/exportClient';
import {
  buildCoverage,
  buildMeasurementRows,
  dayList,
  measurementCutoff,
  parseCivilDate,
  resolvePairs,
  SNAPSHOT_SCHEMA_VERSION,
  type OtsExportRow,
  type ViewerExportRow,
} from '../quividi/measurement';
import { buildSupportHours } from '../quividi/hourly';
import { quividiApiExportSpec } from '../quividi/historyModel';
import type { EffectiveSupportPair } from '../quividi/effectiveScope';
import { digest } from './campaigns';
import { render, renderAudit } from './render.cjs';

export const audienceSecrets = [
  defineSecret('QUIVIDI_API_USERNAME'),
  defineSecret('QUIVIDI_API_TOKEN'),
];

const START_HOUR = 6;
const SUPPORT = 'MUPI DIGITAL';
// Contrato comercial del circuito OUT. Las altas adicionales de Grassfish
// quedan fuera hasta incorporarlas al circuito. Las vinculaciones se leen del CMS.
const CIRCUIT = {
  CHOUT233: true, // Coapa
  CHOUT234: false, // Ajusco
  CHOUT236: true, // Mundo E
  CHOUT237: true, // Tenayuca
  CHOUT239: true, // Eduardo Molina
  CHOUT241: true, // Ánfora
  CHOUT154: true, // Xochimilco
  CHOUT147: true, // Cuajimalpa
  CHOUT242: true, // Alfredo del Mazo
  CHOUT243: true, // Metepec
  CHOUT177: false, // Pedregal
  CHOUT098: false, // Santa Fe
  CHOUT270: false, // El Juguete
  CHOUT842: false, // Mérida Norte
  CHOUT135: true, // Mérida Caucel
};

interface Player {
  cadena?: string;
  boxId: string;
  name: string;
  camera1?: { locationId: number } | null;
  camera2?: { locationId: number } | null;
}

async function loadCircuit() {
  const [snapshot, inventory] = await Promise.all([
    getFirestore().collection('grassfishPlayers').get(),
    fetchQuividiLocations(CHEDRAUI_NETWORK_ID),
  ]);
  const players = snapshot.docs.map((doc) => doc.data() as Player);
  const pairs = Object.entries(CIRCUIT).map(
    ([boxId, measured]): EffectiveSupportPair => {
      const matches = players.filter(
        (player) =>
          player.boxId === boxId &&
          player.cadena?.trim().toUpperCase() === 'CHEDRAUI',
      );
      const player = matches[0];
      const cameras = [
        ...new Set(
          [player?.camera1?.locationId, player?.camera2?.locationId].filter(
            (id): id is number =>
              typeof id === 'number' && Number.isInteger(id) && id > 0,
          ),
        ),
      ];
      if (
        matches.length !== 1 ||
        !player?.name ||
        (measured && cameras.length !== 1)
      ) {
        throw new HttpsError(
          'failed-precondition',
          'Hay una sucursal del circuito Chedraui pendiente de verificar en el catálogo Grassfish.',
        );
      }
      return {
        storeNumber: boxId,
        storeName: player.name.replace(/^CH OUT\s+/i, '').trim(),
        support: SUPPORT,
        source: 'calendar-full-circuit',
        cameraLocationIds: measured ? cameras : [],
        cameraNames: [],
        ekonNumber: null,
      };
    },
  );
  const resolved = resolvePairs(pairs, inventory);
  const ids = pairs.flatMap((pair) => pair.cameraLocationIds ?? []);
  if (resolved.unmappedLocationIds.length || new Set(ids).size !== ids.length) {
    throw new HttpsError(
      'failed-precondition',
      'Revisa la vinculación de cámaras de Chedraui en Grassfish y Quividi.',
    );
  }
  return {
    pairs: resolved.pairs,
    locations: ids.sort((a, b) => a - b).join(','),
  };
}

const SPECS = [
  ['ots', '1h'],
  ['viewers', '1h'],
  ['ots', '1d'],
  ['viewers_demographics', '1d'],
] as const;

async function readSeries(
  locations: string,
  start: string,
  end: string,
  endTime: string,
  [type, resolution]: (typeof SPECS)[number],
  startedAt: number,
) {
  const api = quividiApiExportSpec(type);
  const params: Record<string, string> = {
    locations,
    start: start + 'T00:00:00',
    end: end + 'T' + endTime,
    data_type: api.dataType,
    time_resolution: resolution,
  };
  if (api.groupByDemographics) params.group_by_demographics = '1';
  const key = digest(JSON.stringify(params));
  const file = getStorage()
    .bucket()
    .file(`kam-audience-cache/3365/${key}.json.gz`);
  const read = async (): Promise<QuividiExportPayload | null> => {
    try {
      const [metadata] = await file.getMetadata();
      const ttl = endTime === '23:59:59' ? 24 * 60 * 60 * 1000 : 10 * 60 * 1000;
      if (Date.now() - Date.parse(metadata.updated ?? '') >= ttl) return null;
      const [bytes] = await file.download();
      return JSON.parse(
        gunzipSync(bytes).toString('utf8'),
      ) as QuividiExportPayload;
    } catch (error) {
      if ((error as { code?: unknown }).code === 404) return null;
      throw error;
    }
  };
  const cached = await read();
  if (cached?.data) return cached.data;
  // Reserva el tiempo máximo de una consulta a Quividi y conserva lo obtenido
  // en esta solicitud para que el siguiente intento pueda terminar el informe.
  if (Date.now() - startedAt > 265_000) {
    throw new HttpsError(
      'unavailable',
      'Quividi sigue preparando el informe. Vuelve a pulsar Descargar PDF de audiencia.',
    );
  }
  const payload = await fetchQuividiExport(
    params,
    'live',
    read,
    async (result) => {
      await file.save(gzipSync(JSON.stringify(result)), {
        contentType: 'application/gzip',
        resumable: false,
      });
    },
    true,
    CHEDRAUI_NETWORK_ID,
  );
  if (payload.state !== 'finished' || !payload.data) {
    throw new HttpsError(
      'unavailable',
      'Quividi no pudo entregar los datos de audiencia. Inténtalo de nuevo.',
    );
  }
  return payload.data;
}

interface AudienceRequest {
  id: string;
  name: string;
  periods: Array<{ start: string; end: string; label: string }>;
}

export async function generateAudienceFile(
  { id, name, periods }: AudienceRequest,
  format: 'pdf' | 'xlsx',
) {
  const now = Date.now();
  // Intervalos de cinco minutos comparten la consulta del día en curso.
  const asOf = Math.floor(now / 300_000) * 300_000;
  const startDate = periods[0]?.start;
  const endDate = periods
    .map(({ end }) => end)
    .sort()
    .at(-1);
  if (
    !startDate ||
    !endDate ||
    !parseCivilDate(startDate) ||
    !parseCivilDate(endDate)
  ) {
    throw new HttpsError(
      'failed-precondition',
      'La campaña no tiene una vigencia válida en Ekon.',
    );
  }
  const cutoff = measurementCutoff(startDate, endDate, asOf, START_HOUR);
  const dates = cutoff.measuredEndDate
    ? dayList(startDate, cutoff.measuredEndDate)
    : [];
  if (dates.length === 0) {
    throw new HttpsError(
      'failed-precondition',
      'La campaña aún no tiene un periodo de audiencia consultable.',
    );
  }
  const { pairs, locations } = await loadCircuit();
  const measured = SPECS.map(() => [] as Record<string, unknown>[]);
  const closed = dates.filter((date) => date !== cutoff.partialDate);
  const ranges = [];
  for (let index = 0; index < closed.length; index += 28) {
    ranges.push({
      start: closed[index]!,
      end: closed[Math.min(index + 27, closed.length - 1)]!,
      time: '23:59:59',
    });
  }
  if (cutoff.partialDate && cutoff.partialUntil) {
    ranges.push({
      start: cutoff.partialDate,
      end: cutoff.partialDate,
      time: cutoff.partialUntil + ':00',
    });
  }
  for (const range of ranges) {
    for (let index = 0; index < SPECS.length; index += 2) {
      const results = await Promise.allSettled(
        SPECS.slice(index, index + 2).map((spec) =>
          readSeries(locations, range.start, range.end, range.time, spec, now),
        ),
      );
      results.forEach((result, offset) => {
        if (result.status === 'rejected') throw result.reason;
        measured[index + offset]!.push(...result.value);
      });
    }
  }
  const [hourlyOts, hourlyViewers, ots, viewers] = measured;
  const supportHours = buildSupportHours(
    pairs,
    hourlyOts! as OtsExportRow[],
    hourlyViewers! as ViewerExportRow[],
  ).filter(
    (row) =>
      row.hour >= START_HOUR &&
      row.hour < 22 &&
      (row.date !== cutoff.partialDate ||
        row.hour <= Number(cutoff.partialUntil?.slice(0, 2))),
  );
  if (!supportHours.some((row) => row.status !== 'missing')) {
    throw new HttpsError(
      'failed-precondition',
      'Quividi aún no tiene medición para este periodo. Vuelve a consultarlo más tarde.',
    );
  }
  const coverage = buildCoverage(pairs);
  const report = {
    schemaVersion: SNAPSHOT_SCHEMA_VERSION,
    campaignId: id,
    campaignName: name,
    campaignPeriods: periods,
    retailerLabel: 'Chedraui',
    operationalStartHour: START_HOUR,
    startDate,
    endDate,
    generatedAt: asOf,
    ...cutoff,
    scopeOrigins: [
      {
        support: SUPPORT,
        source: 'calendar-full-circuit',
        pairCount: pairs.length,
        ekonNumber: null,
      },
    ],
    coverage,
    storeCoverage: {
      totalStores: pairs.length,
      mappedStores: coverage.mappedPairs,
      percent: (100 * coverage.mappedPairs) / pairs.length,
    },
    ...buildMeasurementRows(
      pairs,
      dates,
      ots! as OtsExportRow[],
      viewers! as ViewerExportRow[],
    ),
    supportHours,
    unmappedCameraNames: [],
  };
  return Buffer.from(
    await (format === 'xlsx' ? renderAudit(report) : render(report)),
  );
}
