import { createHash } from 'node:crypto';
import {
  combineCameraValues,
  combineCameraAverageSeconds,
  isSingleScreenPair,
  isZoneSplitPair,
  publishedFactor,
} from './cameraCombination';
import type {
  CampaignDoc,
  EffectiveScopeOrigin,
  EffectiveSupportPair,
} from './effectiveScope';

/**
 * Lógica pura del reporte de audiencia Quividi.
 *
 * Extraída de `index.ts` sin cambios de comportamiento para poder probarla:
 * este módulo no importa `firebase-admin` ni `firebase-functions`, así que sus
 * pruebas corren con el Vitest de la raíz sin instalar las dependencias de
 * `functions/`. El acceso a VidiCenter, a Firestore y las callables siguen en
 * `index.ts`.
 */

export interface ReportCoverage {
  totalPairs: number;
  mappedPairs: number;
  percent: number;
  bySupport: Array<{
    support: string;
    totalPairs: number;
    mappedPairs: number;
    percent: number;
  }>;
  /**
   * Soportes del universo sin punto de medición asignado (v10): el informe
   * comercial los completa con el promedio de su formato y la hoja
   * «Auditoría de cifras» los lista por tienda.
   */
  unmappedPairs: Array<{
    storeNumber: string;
    storeName: string;
    support: string;
  }>;
}

export const ACTIVE_CACHE_MS = 24 * 60 * 60 * 1000;
export const PARTIAL_DURATION_RATIO = 0.8;

export type MeasurementStatus = 'complete' | 'partial' | 'missing';

export interface TopologyLocation {
  id: number;
  name?: string;
  label?: string;
  box_id?: number | null;
  site_id?: number | null;
  active?: boolean;
  last_seen?: string | null;
}

export interface OtsExportRow {
  location_id?: number;
  period_start?: string;
  duration?: number;
  ots_count?: number;
  effective_ots_count?: number;
}

export interface ViewerExportRow {
  location_id?: number;
  period_start?: string;
  watcher_count?: number;
  attention_time_in_tenths_of_sec?: number;
  dwell_time_in_tenths_of_sec?: number;
  gender?: number;
  age?: number;
}

export interface SupportPair extends EffectiveSupportPair {
  cameras: TopologyLocation[];
}

export interface CameraDay {
  locationId: number;
  locationName: string;
  boxId: number | null;
  siteId: number | null;
  active: boolean;
  lastSeen: string | null;
  date: string;
  storeNumber: string;
  storeName: string;
  support: string;
  durationSeconds: number;
  ots: number;
  effectiveOts: number;
  watchers: number;
  attentionTenths: number;
  dwellTenths: number;
  status: MeasurementStatus;
}

export interface SupportDay {
  date: string;
  storeNumber: string;
  storeName: string;
  support: string;
  configuredCameras: number;
  measuredCameras: number;
  status: MeasurementStatus;
  ots: number;
  effectiveOts: number;
  watchers: number;
  attentionSeconds: number;
  dwellSeconds: number;
  /** Zona partida (Mupi de Insurgentes, BANNER DIGITAL): sus cámaras se suman. */
  zoneSplit: boolean;
  /** Factor aplicado a la cifra publicada (1 o 2, `publishedFactor`; v10). */
  publishedFactor: number;
  /**
   * Cifra de cara a marca: igual a `ots`/`effectiveOts`/`watchers` salvo que
   * el circuito tenga 1 cámara configurada, o 2 sin ser de zona partida (sin
   * importar cuántas reportaron ese día), caso en el que se duplica
   * (`duplicatesPublishedValue` en `cameraCombination.ts`). El Mupi de
   * Polanco (pantalla única) nunca se duplica.
   */
  publishedOts: number;
  publishedEffectiveOts: number;
  publishedWatchers: number;
}

export interface DemographicRow {
  date: string;
  storeNumber: string;
  storeName: string;
  support: string;
  gender: number;
  age: number;
  /** Combinado con la misma regla que `SupportDay.watchers` (sin duplicar). */
  watchers: number;
  /** `watchers` duplicado donde aplica (`duplicatesPublishedValue`). */
  publishedWatchers: number;
  /** Lectura tal cual de cada cámara del par, por `locationId`. */
  cameraWatchers: Array<{ locationId: number; watchers: number }>;
}

export interface Incident {
  storeNumber: string;
  storeName: string;
  support: string;
  locationId: number;
  locationName: string;
  dates: string[];
  status: 'partial' | 'missing';
}

// v5: agrega publishedOts/publishedEffectiveOts/publishedWatchers a
// SupportDay/SupportHour (duplicación por cámara única). Un snapshot v4
// cacheado no tiene esos campos; el frontend los lee directo y los trata
// como 0 ante su ausencia, así que debe invalidarse y regenerarse, no
// servirse tal cual.
// v6: agrega el corte de medición (`measuredEndDate`, `partialDate`,
// `partialUntil`) para el día incompleto en horario operativo.
// v7: circuitos de 2 cámaras (fuera de zona partida) toman la lectura más
// alta y la duplican; cambia `ots`/`published*` sin cambiar la forma, así que
// los snapshots v6 deben regenerarse.
// v8: Attention/Dwell Time de pares multi-cámara fuera de zona partida salen
// sólo de la cámara con más watchers (`combineCameraAverageSeconds`); cambia
// cifras sin cambiar la forma, así que los snapshots v7 deben regenerarse.
// Vive aquí (no en index.ts) para que la auditoría de Fase 3 valide los
// snapshots con la misma versión sin importar index.ts (ciclo).
// v9: `supportHours[].cameraReadings` en pares de zona partida con 2+
// cámaras, para que el informe comercial rellene la cara sin dato con su
// propio promedio dentro de la franja operativa; cambia la forma, así que los
// snapshots v8 deben regenerarse.
// v10 (octubre 2026, Mupis igual que Banners): `coverage.unmappedPairs`
// (soportes del universo sin punto de medición), `cameraReadings` en TODO par
// de 2+ cámaras (no sólo zona partida), `zoneSplit` y `publishedFactor` en
// `SupportHour`/`SupportDay`; zona partida sólo para el Mupi de Insurgentes
// (y BANNER DIGITAL) y el Mupi de Polanco publica sin duplicar. Cambia forma
// y cifras, así que los snapshots v9 deben regenerarse.
export const SNAPSHOT_SCHEMA_VERSION = 10;

export function parseCivilDate(value: string): string | null {
  const text = value.trim();
  let match = text.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  if (match) {
    return [
      match[1],
      match[2]!.padStart(2, '0'),
      match[3]!.padStart(2, '0'),
    ].join('-');
  }
  match = text.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (match) {
    return [
      match[3],
      match[2]!.padStart(2, '0'),
      match[1]!.padStart(2, '0'),
    ].join('-');
  }
  return null;
}

export function dayList(start: string, end: string): string[] {
  const startDate = new Date(`${start}T00:00:00Z`);
  const endDate = new Date(`${end}T00:00:00Z`);
  const days: string[] = [];
  for (
    let cursor = startDate.getTime();
    cursor <= endDate.getTime();
    cursor += 86_400_000
  ) {
    days.push(new Date(cursor).toISOString().slice(0, 10));
  }
  return days;
}

export function lastCompleteUtcDate(now: number): string {
  const date = new Date(now);
  date.setUTCHours(0, 0, 0, 0);
  date.setUTCDate(date.getUTCDate() - 1);
  return date.toISOString().slice(0, 10);
}

/** Franja operativa de tiendas (hora de la Ciudad de México). */
export const OPERATIONAL_START_HOUR = 10;
export const OPERATIONAL_END_HOUR = 22;
/** Vida de un snapshot que trae el día en curso (día incompleto). */
export const PARTIAL_DAY_CACHE_MS = 60 * 60 * 1000;

function mexicoClock(now: number): {
  date: string;
  hour: number;
  minute: number;
} {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Mexico_City',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const part = (type: string) =>
    parts.find((item) => item.type === type)?.value ?? '';
  return {
    date: `${part('year')}-${part('month')}-${part('day')}`,
    hour: Number(part('hour')),
    minute: Number(part('minute')),
  };
}

function previousDate(date: string): string {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() - 1);
  return value.toISOString().slice(0, 10);
}

/** Last closed civil day shared by ingestion, health and commercial rollups. */
export function lastCompleteMexicoDate(now: number): string {
  return previousDate(mexicoClock(now).date);
}

/**
 * Corte de medición del informe de campaña, en hora de la Ciudad de México
 * (el día de la operación es el de las tiendas, no el UTC):
 *
 * - antes de las 10:00 → hasta ayer (hoy todavía no tiene datos útiles);
 * - de 10:00 a 22:00 → incluye hoy como **día incompleto**, medido hasta la
 *   hora de la consulta (`partialUntil`, `HH:MM`);
 * - desde las 22:00 → incluye hoy como día completo (cerró la operación).
 */
export interface MeasurementCutoff {
  /** Último día que se pide a Quividi; `null` si la campaña aún no empieza. */
  measuredEndDate: string | null;
  /** Día en curso incluido con datos parciales, o `null`. */
  partialDate: string | null;
  /** Hora local (`HH:MM`) hasta la que se midió el día incompleto. */
  partialUntil: string | null;
}

export function measurementCutoff(
  startDate: string,
  scheduledEndDate: string,
  now: number,
  startHour = OPERATIONAL_START_HOUR,
): MeasurementCutoff {
  const clock = mexicoClock(now);
  const operating =
    clock.hour >= startHour && clock.hour < OPERATIONAL_END_HOUR;
  const cutoff = clock.hour < startHour ? previousDate(clock.date) : clock.date;
  const endDate = scheduledEndDate < cutoff ? scheduledEndDate : cutoff;
  if (endDate < startDate) {
    return { measuredEndDate: null, partialDate: null, partialUntil: null };
  }
  const partial = operating && endDate === clock.date;
  return {
    measuredEndDate: endDate,
    partialDate: partial ? clock.date : null,
    partialUntil: partial
      ? `${String(clock.hour).padStart(2, '0')}:${String(clock.minute).padStart(2, '0')}`
      : null,
  };
}

export function measurableEndDate(
  startDate: string,
  scheduledEndDate: string,
  now: number,
): string | null {
  return measurementCutoff(startDate, scheduledEndDate, now).measuredEndDate;
}

export function recordDate(periodStart: unknown): string | null {
  if (typeof periodStart !== 'string') return null;
  const match = periodStart.match(/^(\d{4}-\d{2}-\d{2})/);
  return match?.[1] ?? null;
}

export function numeric(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

export function average(values: readonly number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

export function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2
    : (sorted[mid] ?? 0);
}

export function percentage(part: number, total: number): number {
  return total > 0 ? (part / total) * 100 : 0;
}

export function resolvePairs(
  pairs: EffectiveSupportPair[],
  locations: TopologyLocation[],
): {
  pairs: SupportPair[];
  unmappedCameraNames: string[];
  unmappedLocationIds: number[];
} {
  const byName = new Map<string, TopologyLocation[]>();
  const byId = new Map<number, TopologyLocation>();
  for (const location of locations) {
    byId.set(location.id, location);
    const name = (location.name ?? location.label ?? '').trim();
    if (!name) continue;
    const group = byName.get(name) ?? [];
    group.push(location);
    byName.set(name, group);
  }

  const unmappedNames = new Set<string>();
  const unmappedIds = new Set<number>();
  const resolved = pairs.map((pair) => {
    const cameras: TopologyLocation[] = [];
    const cameraIds = new Set<number>();

    for (const id of pair.cameraLocationIds ?? []) {
      const location = byId.get(id);
      if (location) {
        if (!cameraIds.has(location.id)) {
          cameras.push(location);
          cameraIds.add(location.id);
        }
      } else {
        unmappedIds.add(id);
      }
    }

    for (const name of pair.cameraNames) {
      const candidates = byName.get(name) ?? [];
      if (candidates.length === 1) {
        const location = candidates[0]!;
        if (!cameraIds.has(location.id)) {
          cameras.push(location);
          cameraIds.add(location.id);
        }
      } else {
        unmappedNames.add(
          candidates.length === 0 ? name : `${name} (duplicada en Quividi)`,
        );
      }
    }
    return { ...pair, cameras };
  });
  return {
    pairs: resolved,
    unmappedCameraNames: Array.from(unmappedNames).sort(),
    unmappedLocationIds: Array.from(unmappedIds).sort((a, b) => a - b),
  };
}

/**
 * Diagnóstico legible de las cámaras que no se pudieron asociar: alias sin
 * location (o duplicados) y Location ID del catálogo que Quividi ya no tiene.
 * El reporte/Excel sólo expone nombres, así que el ID se etiqueta con su par
 * para saber qué slot falló.
 */
export function unmappedCameraLabels(
  pairs: readonly EffectiveSupportPair[],
  resolved: { unmappedCameraNames: string[]; unmappedLocationIds: number[] },
): string[] {
  const missing = new Set(resolved.unmappedLocationIds);
  const labels = new Set(resolved.unmappedCameraNames);
  for (const pair of pairs) {
    for (const id of pair.cameraLocationIds ?? []) {
      if (!missing.has(id)) continue;
      const store = [pair.storeNumber, pair.storeName]
        .filter(Boolean)
        .join(' ');
      labels.add(
        `Location ID ${id} · ${store} · ${pair.support} (no existe en Quividi)`,
      );
    }
  }
  return Array.from(labels).sort();
}

export function buildCoverage(pairs: SupportPair[]): ReportCoverage {
  const supports = new Map<
    string,
    { totalPairs: number; mappedPairs: number }
  >();
  let mappedPairs = 0;
  const unmappedPairs: ReportCoverage['unmappedPairs'] = [];
  for (const pair of pairs) {
    const mapped = pair.cameras.length > 0;
    if (mapped) mappedPairs += 1;
    else
      unmappedPairs.push({
        storeNumber: pair.storeNumber,
        storeName: pair.storeName,
        support: pair.support,
      });
    const current = supports.get(pair.support) ?? {
      totalPairs: 0,
      mappedPairs: 0,
    };
    current.totalPairs += 1;
    if (mapped) current.mappedPairs += 1;
    supports.set(pair.support, current);
  }
  return {
    totalPairs: pairs.length,
    mappedPairs,
    percent: percentage(mappedPairs, pairs.length),
    bySupport: Array.from(supports, ([support, value]) => ({
      support,
      ...value,
      percent: percentage(value.mappedPairs, value.totalPairs),
    })).sort((a, b) => a.support.localeCompare(b.support, 'es')),
    unmappedPairs: unmappedPairs.sort(
      (a, b) =>
        a.support.localeCompare(b.support, 'es') ||
        a.storeNumber.localeCompare(b.storeNumber, 'es', { numeric: true }),
    ),
  };
}

export function inputSignature(
  campaign: CampaignDoc,
  pairs: EffectiveSupportPair[],
  scopeOrigins: EffectiveScopeOrigin[],
  startDate: string,
  endDate: string,
): string {
  const payload = JSON.stringify({
    name: campaign.name ?? '',
    startDate,
    endDate,
    scopeOrigins,
    pairs: pairs
      .map((pair) => ({
        storeNumber: pair.storeNumber,
        support: pair.support,
        cameraNames: [...pair.cameraNames].sort(),
        cameraLocationIds: [...(pair.cameraLocationIds ?? [])].sort(
          (a, b) => a - b,
        ),
        source: pair.source,
        ekonNumber: pair.ekonNumber,
      }))
      .sort((a, b) =>
        `${a.storeNumber}|${a.support}`.localeCompare(
          `${b.storeNumber}|${b.support}`,
        ),
      ),
  });
  return createHash('sha256').update(payload).digest('hex');
}

/**
 * Indica si el snapshot guardado todavía sirve.
 *
 * Sólo se reutiliza si se generó con el mismo corte de medición que tocaría
 * ahora (`measurementCutoff`): en cuanto cierra un día, empieza la franja
 * operativa o termina, se vuelve a pedir. Con día incompleto vive como máximo
 * una hora (`PARTIAL_DAY_CACHE_MS`); si no, hasta 24 h. Antes, un informe
 * generado el día 1 se seguía sirviendo el día 2 sin el día 1.
 *
 * Es definitivo cuando su corte ya cubrió el fin de vigencia completo.
 */
export function snapshotIsFresh(
  generatedAt: number,
  startDate: string,
  endDate: string,
  now: number,
): boolean {
  const saved = measurementCutoff(startDate, endDate, generatedAt);
  const savedLiveDay =
    saved.measuredEndDate !== null &&
    saved.measuredEndDate > lastCompleteMexicoDate(generatedAt);
  // The 22:00 operational cutoff is still provisional source data until D-1 is ingested.
  if (savedLiveDay && saved.measuredEndDate! <= lastCompleteMexicoDate(now))
    return false;
  if (
    saved.measuredEndDate === endDate &&
    saved.partialDate === null &&
    !savedLiveDay
  ) {
    return true;
  }
  const current = measurementCutoff(startDate, endDate, now);
  if (
    saved.measuredEndDate !== current.measuredEndDate ||
    saved.partialDate !== current.partialDate
  ) {
    return false;
  }
  const ttl = saved.partialDate ? PARTIAL_DAY_CACHE_MS : ACTIVE_CACHE_MS;
  return now - generatedAt < ttl;
}

export function viewerByLocationDay(rows: ViewerExportRow[]): Map<
  string,
  {
    watchers: number;
    attentionTenths: number;
    dwellTenths: number;
    demographics: Map<string, number>;
  }
> {
  const result = new Map<
    string,
    {
      watchers: number;
      attentionTenths: number;
      dwellTenths: number;
      demographics: Map<string, number>;
    }
  >();
  for (const row of rows) {
    const locationId = numeric(row.location_id);
    const date = recordDate(row.period_start);
    if (!locationId || !date) continue;
    const key = `${locationId}|${date}`;
    const current = result.get(key) ?? {
      watchers: 0,
      attentionTenths: 0,
      dwellTenths: 0,
      demographics: new Map<string, number>(),
    };
    const watchers = numeric(row.watcher_count);
    current.watchers += watchers;
    current.attentionTenths += numeric(row.attention_time_in_tenths_of_sec);
    current.dwellTenths += numeric(row.dwell_time_in_tenths_of_sec);
    const gender = numeric(row.gender);
    const age = numeric(row.age);
    const demoKey = `${gender}|${age}`;
    current.demographics.set(
      demoKey,
      (current.demographics.get(demoKey) ?? 0) + watchers,
    );
    result.set(key, current);
  }
  return result;
}

export function otsByLocationDay(
  rows: OtsExportRow[],
): Map<string, OtsExportRow> {
  const result = new Map<string, OtsExportRow>();
  for (const row of rows) {
    const locationId = numeric(row.location_id);
    const date = recordDate(row.period_start);
    if (!locationId || !date) continue;
    result.set(`${locationId}|${date}`, row);
  }
  return result;
}

export function buildMeasurementRows(
  pairs: SupportPair[],
  dates: string[],
  otsRows: OtsExportRow[],
  viewerRows: ViewerExportRow[],
): {
  cameraDays: CameraDay[];
  supportDays: SupportDay[];
  demographics: DemographicRow[];
  incidents: Incident[];
} {
  const ots = otsByLocationDay(otsRows);
  const viewers = viewerByLocationDay(viewerRows);
  const medians = new Map<number, number>();

  for (const pair of pairs) {
    for (const camera of pair.cameras) {
      const durations = dates
        .map((date) => numeric(ots.get(`${camera.id}|${date}`)?.duration))
        .filter((duration) => duration > 0);
      medians.set(camera.id, median(durations));
    }
  }

  const cameraDays: CameraDay[] = [];
  const cameraDayIndex = new Map<string, CameraDay>();
  for (const pair of pairs) {
    for (const camera of pair.cameras) {
      const baseline = medians.get(camera.id) ?? 0;
      for (const date of dates) {
        const key = `${camera.id}|${date}`;
        const otsRow = ots.get(key);
        const viewer = viewers.get(key);
        const duration = numeric(otsRow?.duration);
        let status: MeasurementStatus = 'complete';
        if (!otsRow) status = 'missing';
        else if (
          baseline > 0 &&
          duration > 0 &&
          duration < baseline * PARTIAL_DURATION_RATIO
        ) {
          status = 'partial';
        }
        const row: CameraDay = {
          locationId: camera.id,
          locationName: (
            camera.name ??
            camera.label ??
            String(camera.id)
          ).trim(),
          boxId: camera.box_id ?? null,
          siteId: camera.site_id ?? null,
          active: camera.active !== false,
          lastSeen: camera.last_seen ?? null,
          date,
          storeNumber: pair.storeNumber,
          storeName: pair.storeName,
          support: pair.support,
          durationSeconds: duration,
          ots: numeric(otsRow?.ots_count),
          effectiveOts: numeric(otsRow?.effective_ots_count),
          watchers: viewer?.watchers ?? 0,
          attentionTenths: viewer?.attentionTenths ?? 0,
          dwellTenths: viewer?.dwellTenths ?? 0,
          status,
        };
        cameraDays.push(row);
        cameraDayIndex.set(key, row);
      }
    }
  }

  const supportDays: SupportDay[] = [];
  const demographics: DemographicRow[] = [];
  for (const pair of pairs) {
    if (pair.cameras.length === 0) continue;
    const zoneSplit = isZoneSplitPair(pair);
    const factor = publishedFactor(
      pair.cameras.length,
      zoneSplit,
      isSingleScreenPair(pair),
    );
    for (const date of dates) {
      const all = pair.cameras
        .map((camera) => cameraDayIndex.get(`${camera.id}|${date}`))
        .filter((row): row is CameraDay => row != null);
      const complete = all.filter((row) => row.status === 'complete');
      const partial = all.filter((row) => row.status === 'partial');
      const selected = complete.length > 0 ? complete : partial;
      const status: MeasurementStatus =
        selected.length === 0
          ? 'missing'
          : all.every((row) => row.status === 'complete')
            ? 'complete'
            : 'partial';
      const dayOts = combineCameraValues(
        selected.map((row) => row.ots),
        zoneSplit,
      );
      const dayEffectiveOts = combineCameraValues(
        selected.map((row) => row.effectiveOts),
        zoneSplit,
      );
      // Watchers siguen la misma regla que OTS: suma en zona partida (dos
      // audiencias), la más alta en cualquier otro caso.
      const dayWatchers = combineCameraValues(
        selected.map((row) => row.watchers),
        zoneSplit,
      );
      supportDays.push({
        date,
        storeNumber: pair.storeNumber,
        storeName: pair.storeName,
        support: pair.support,
        configuredCameras: all.length,
        measuredCameras: selected.length,
        status,
        zoneSplit,
        publishedFactor: factor,
        ots: dayOts,
        effectiveOts: dayEffectiveOts,
        watchers: dayWatchers,
        publishedOts: dayOts * factor,
        publishedEffectiveOts: dayEffectiveOts * factor,
        publishedWatchers: dayWatchers * factor,
        attentionSeconds: combineCameraAverageSeconds(
          selected.map((row) => ({
            watchers: row.watchers,
            tenths: row.attentionTenths,
          })),
          zoneSplit,
        ),
        dwellSeconds: combineCameraAverageSeconds(
          selected.map((row) => ({
            watchers: row.watchers,
            tenths: row.dwellTenths,
          })),
          zoneSplit,
        ),
      });

      if (selected.length === 0) continue;
      const demoKeys = new Set<string>();
      for (const row of selected) {
        const viewer = viewers.get(`${row.locationId}|${date}`);
        for (const key of viewer?.demographics.keys() ?? []) demoKeys.add(key);
      }
      // Misma cámara de referencia que los watchers del día: en zona partida
      // se suman todas; si no, el perfil sale de la cámara con más watchers.
      const reference = zoneSplit
        ? selected
        : selected.reduce<CameraDay[]>(
            (best, row) =>
              best.length === 0 || row.watchers > best[0]!.watchers
                ? [row]
                : best,
            [],
          );
      for (const demoKey of demoKeys) {
        const [genderText, ageText] = demoKey.split('|');
        const countOf = (row: CameraDay) =>
          viewers.get(`${row.locationId}|${date}`)?.demographics.get(demoKey) ??
          0;
        const combined = reference.reduce((sum, row) => sum + countOf(row), 0);
        demographics.push({
          date,
          storeNumber: pair.storeNumber,
          storeName: pair.storeName,
          support: pair.support,
          gender: Number(genderText),
          age: Number(ageText),
          watchers: combined,
          publishedWatchers: combined * factor,
          cameraWatchers: selected.map((row) => ({
            locationId: row.locationId,
            watchers: countOf(row),
          })),
        });
      }
    }
  }

  const incidentsMap = new Map<string, Incident>();
  for (const row of cameraDays) {
    if (row.status === 'complete') continue;
    const incidentStatus = row.status === 'missing' ? 'missing' : 'partial';
    const key = `${row.locationId}|${incidentStatus}`;
    const incident = incidentsMap.get(key) ?? {
      storeNumber: row.storeNumber,
      storeName: row.storeName,
      support: row.support,
      locationId: row.locationId,
      locationName: row.locationName,
      dates: [],
      status: incidentStatus,
    };
    incident.dates.push(row.date);
    incidentsMap.set(key, incident);
  }

  return {
    cameraDays,
    supportDays,
    demographics,
    incidents: Array.from(incidentsMap.values()),
  };
}
