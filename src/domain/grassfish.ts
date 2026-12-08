import * as XLSX from 'xlsx';

export const GRASSFISH_IMPORT_LIMIT = 400;

export interface GrassfishCamera {
  locationId: number;
}

export interface GrassfishPlayer {
  cadena?: string;
  boxId: string;
  name: string;
  storeKey: string | null;
  displayCount: 2;
  camera1: GrassfishCamera | null;
  camera2: GrassfishCamera | null;
  audienceMode: 'primary' | 'both';
}

const HEADERS = [
  'Box-ID',
  'Player',
  'Clave tienda',
  'Location ID 1',
  'Location ID 2',
  'Total audiencia',
];

function camera(location: string): GrassfishCamera | null {
  if (!location) return null;
  if (!/^[1-9]\d{0,14}$/.test(location)) {
    throw new Error('El Location ID de Quividi debe ser un entero positivo.');
  }
  return { locationId: Number(location) };
}

export type GrassfishPlayerFields = {
  boxId: string;
  name: string;
  cadena: string;
  storeKey: string;
  loc1: string;
  loc2: string;
  mode: string;
};

export function buildGrassfishPlayer(
  fields: GrassfishPlayerFields,
): GrassfishPlayer {
  const { boxId, name, cadena, storeKey, loc1, loc2, mode } = fields;
  if (!/^[A-Z0-9_-]{1,40}$/.test(boxId) || !name || name.length > 150) {
    throw new Error('Box-ID o nombre de player inválido.');
  }
  if (storeKey && !/^[A-Za-z0-9_-]{1,80}$/.test(storeKey)) {
    throw new Error('La clave maestra de tienda es inválida.');
  }
  const camera1 = camera(loc1);
  const camera2 = camera(loc2);
  if (camera2 && !camera1) throw new Error('Captura primero la cámara 1.');
  if (mode && mode !== 'primary' && mode !== 'both') {
    throw new Error('Total audiencia debe ser primary o both.');
  }
  if (mode === 'both' && !camera2)
    throw new Error('El modo both requiere dos cámaras.');
  if (camera2 && camera1?.locationId === camera2.locationId) {
    throw new Error('Location ID de Quividi duplicado.');
  }
  return {
    ...(cadena ? { cadena } : {}),
    boxId,
    name,
    storeKey: storeKey || null,
    displayCount: 2,
    camera1,
    camera2,
    audienceMode: mode === 'both' ? 'both' : 'primary',
  };
}

export function parseGrassfishCatalog(
  input: string | ArrayBuffer,
): GrassfishPlayer[] {
  const workbook =
    typeof input === 'string'
      ? XLSX.read(input.replace(/^\uFEFF/, ''), {
          type: 'string',
          raw: true,
          FS: ',',
        })
      : XLSX.read(input, { type: 'array' });
  const sheetName = workbook.SheetNames[0];
  const sheet = sheetName ? workbook.Sheets[sheetName] : undefined;
  if (!sheet) throw new Error('El archivo está vacío.');
  const [headers, ...rows] = XLSX.utils.sheet_to_json<string[]>(sheet, {
    header: 1,
    defval: '',
    blankrows: false,
  });
  const expectedHeaders =
    headers?.length === HEADERS.length + 1 ? [...HEADERS, 'Cadena'] : HEADERS;
  if (
    !headers ||
    headers.length !== expectedHeaders.length ||
    expectedHeaders.some(
      (header, index) => header !== String(headers[index] ?? '').trim(),
    )
  ) {
    throw new Error(
      'El encabezado debe ser: ' +
        HEADERS.join(', ') +
        '. Puedes añadir Cadena al final.',
    );
  }
  if (!rows.length || rows.length > GRASSFISH_IMPORT_LIMIT) {
    throw new Error('El archivo debe contener entre 1 y 400 players.');
  }

  const playerIds = new Set<string>();
  const locations = new Set<number>();
  return rows.map((row, idx) => {
    const [
      boxId = '',
      name = '',
      storeKey = '',
      loc1 = '',
      loc2 = '',
      mode = '',
      cadena = '',
    ] = row.map((cell) => String(cell).trim());
    try {
      const player = buildGrassfishPlayer({
        boxId,
        name,
        cadena,
        storeKey,
        loc1,
        loc2,
        mode,
      });
      if (playerIds.has(boxId)) throw new Error('Box-ID de player duplicado.');
      playerIds.add(boxId);
      for (const point of [player.camera1, player.camera2]) {
        if (!point) continue;
        if (locations.has(point.locationId)) {
          throw new Error('Location ID de Quividi duplicado.');
        }
        locations.add(point.locationId);
      }
      return player;
    } catch (error) {
      throw new Error(
        `Registro ${idx + 1} (${boxId}): ${(error as Error).message}`,
      );
    }
  });
}

export function exportGrassfishCatalog(players: readonly GrassfishPlayer[]) {
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(
    workbook,
    XLSX.utils.aoa_to_sheet([
      [...HEADERS, 'Cadena'],
      ...players.map((player) => [
        player.boxId,
        player.name,
        player.storeKey ?? '',
        player.camera1?.locationId ?? '',
        player.camera2?.locationId ?? '',
        player.audienceMode,
        player.cadena ?? 'Chedraui',
      ]),
    ]),
    'Players',
  );
  return workbook;
}
