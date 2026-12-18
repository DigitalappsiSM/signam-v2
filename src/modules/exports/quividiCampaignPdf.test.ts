import { readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { QuividiCampaignReport, QuividiSupportDay } from '@/domain';
import {
  buildQuividiCampaignPdfBlob,
  quividiCampaignPdfFileName,
} from './quividiCampaignPdf';
import {
  brandCampaignSummary,
  brandCoverage,
  brandGenderAge,
  brandOperationalReport,
  brandTopStores,
  formatCount,
  formatPercent,
} from './quividiBrandReport';
import { brandGapFilledReport } from './quividiGapFill';

function report(): QuividiCampaignReport {
  const dates = ['2026-08-11', '2026-08-12', '2026-08-15', '2026-08-16'];
  const stores = [
    { storeNumber: '3', storeName: 'POLANCO' },
    { storeNumber: '7', storeName: 'SANTA FE' },
  ];
  return {
    schemaVersion: 4,
    campaignId: 'c1',
    campaignName: 'VENTA PERFUMERÍA',
    startDate: '2026-08-11',
    endDate: '2026-08-16',
    generatedAt: Date.parse('2026-08-17T12:00:00Z'),
    scopeOrigins: [],
    coverage: { totalPairs: 2, mappedPairs: 2, percent: 100, bySupport: [] },
    storeCoverage: { totalStores: 2, mappedStores: 2, percent: 100 },
    cameraDays: [],
    supportDays: dates.flatMap((date) =>
      stores.map((store) => ({
        date,
        ...store,
        support: 'MUPI DIGITAL',
        configuredCameras: 2,
        measuredCameras: 1,
        status: 'complete' as const,
        ots: 1200,
        effectiveOts: 900,
        watchers: 190,
        publishedOts: 1200,
        publishedEffectiveOts: 900,
        publishedWatchers: 190,
        attentionSeconds: 2.8,
        dwellSeconds: 22.4,
      })),
    ),
    supportHours: [],
    demographics: [1, 2].flatMap((gender) =>
      [2, 3].map((age) => ({
        date: '2026-08-11',
        storeNumber: '3',
        storeName: 'POLANCO',
        support: 'MUPI DIGITAL',
        gender,
        age,
        watchers: 100 * gender + age,
      })),
    ),
    incidents: [],
    unmappedCameraNames: [],
  };
}

describe('informe de audiencia en PDF', () => {
  it('nombra el archivo por campaña y vigencia, sin citar la plataforma', () => {
    const name = quividiCampaignPdfFileName(report());
    expect(name).toBe('Audiencia_VENTA PERFUMERÍA_2026-08-11_2026-08-16.pdf');
    expect(name.toLowerCase()).not.toContain('quividi');
    expect(name.toLowerCase()).not.toContain('signam');
  });

  it('sanea caracteres no válidos del nombre de campaña', () => {
    expect(
      quividiCampaignPdfFileName({
        ...report(),
        campaignName: 'VENTA/ESPECIAL: 2026',
      }),
    ).toContain('VENTA_ESPECIAL_ 2026');
  });

  it('genera el documento comercial completo', async () => {
    const blob = await buildQuividiCampaignPdfBlob(report());
    expect(blob.size).toBeGreaterThan(1000);
  });

  it('genera el documento aunque no existan datos demográficos', async () => {
    const blob = await buildQuividiCampaignPdfBlob({
      ...report(),
      demographics: [],
    });
    expect(blob.size).toBeGreaterThan(1000);
  });
});

/**
 * Comprobaciones de renderizado.
 *
 * Los tests anteriores sólo verifican que el blob exista. Estos recorren el
 * flujo completo con fotografías reales del repositorio y revisan el PDF
 * resultante: jsPDF escribe `NaN` en el flujo de contenido cuando una
 * coordenada sale de una división entre cero, y el archivo se corrompe sin que
 * nada falle en tiempo de ejecución.
 */
describe('renderizado del informe', () => {
  const DAYS = 60;
  const dates = Array.from({ length: DAYS }, (_, index) =>
    new Date(Date.UTC(2026, 5, 1) + index * 86_400_000)
      .toISOString()
      .slice(0, 10),
  );

  function longCampaign(): QuividiCampaignReport {
    const supportDays: QuividiSupportDay[] = [];
    for (let store = 0; store < 22; store += 1) {
      const supports =
        store < 6 ? ['MUPI DIGITAL', 'VIDEO WALL'] : ['MUPI DIGITAL'];
      for (const support of supports) {
        dates.forEach((date, day) => {
          const down = (store * 7 + day) % 11 < 4;
          const ots = down ? 0 : 30_000 + ((store * 13 + day * 7) % 22_000);
          const effectiveOts = down ? 0 : 20_000;
          const watchers = down ? 0 : 5_000;
          supportDays.push({
            date,
            storeNumber: String(store + 1),
            storeName: `TIENDA ${store + 1}`,
            support,
            configuredCameras: 2,
            measuredCameras: down ? 0 : 1,
            status: down
              ? ('missing' as const)
              : day % 9 === 0
                ? ('partial' as const)
                : ('complete' as const),
            ots,
            effectiveOts,
            watchers,
            publishedOts: ots,
            publishedEffectiveOts: effectiveOts,
            publishedWatchers: watchers,
            attentionSeconds: 2.8,
            dwellSeconds: 22.4,
          });
        });
      }
    }
    // Día medido de la tienda 1 (el día 0 está caído).
    const supportHours = Array.from({ length: 24 }, (_, hour) => ({
      date: dates[4] ?? '',
      hour,
      storeNumber: '1',
      storeName: 'TIENDA 1',
      support: 'MUPI DIGITAL',
      configuredCameras: 2,
      measuredCameras: 1,
      status: 'complete' as const,
      ots:
        hour >= 12 && hour < 18
          ? 4_500
          : hour >= 18
            ? 2_800
            : hour >= 6
              ? 2_700
              : 60,
      effectiveOts: 0,
      watchers: 200,
      publishedOts:
        hour >= 12 && hour < 18
          ? 4_500
          : hour >= 18
            ? 2_800
            : hour >= 6
              ? 2_700
              : 60,
      publishedEffectiveOts: 0,
      publishedWatchers: 200,
      attentionSeconds: 0,
      dwellSeconds: 0,
    }));

    return {
      ...report(),
      campaignName: 'VENTA PERFUMERÍA 2026',
      startDate: dates[0] ?? '',
      endDate: dates[DAYS - 1] ?? '',
      generatedAt: Date.parse(`${dates[DAYS - 1]}T12:00:00Z`) + 86_400_000,
      coverage: { totalPairs: 30, mappedPairs: 28, percent: 93, bySupport: [] },
      storeCoverage: { totalStores: 24, mappedStores: 22, percent: 91.7 },
      supportDays,
      supportHours,
      // Día medido de la tienda 1 (el día 0 está caído): la demografía se
      // concilia con los watchers publicados de ese par-día.
      demographics: [1, 2].flatMap((gender) =>
        [1, 2, 3, 4, 0].map((age) => ({
          date: dates[4] ?? '',
          storeNumber: '1',
          storeName: 'TIENDA 1',
          support: 'MUPI DIGITAL',
          gender,
          age,
          watchers: gender === 2 ? 540 + age * 90 : 460 + age * 70,
        })),
      ),
    };
  }

  /** Sirve las fotografías del repositorio en lugar de la red. */
  function serveRepoAssets(): void {
    const files: Record<string, Buffer> = {};
    for (const name of [
      'instore-media-color.png',
      'liverpool-mupi-cover.jpg',
      'liverpool-banner-closing.jpg',
      'chedraui-mupi-closing.jpg',
    ]) {
      files[`/report-assets/${name}`] = readFileSync(
        `public/report-assets/${name}`,
      );
    }
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const file = files[String(input)];
      if (!file) return { ok: false } as Response;
      return {
        ok: true,
        blob: async () =>
          new Blob([new Uint8Array(file)], { type: 'image/jpeg' }),
      } as unknown as Response;
    }) as typeof fetch;
  }

  async function bytesOf(blob: Blob): Promise<Buffer> {
    return await new Promise<Buffer>((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('no se pudo leer el PDF'));
      reader.onload = () => resolve(Buffer.from(reader.result as ArrayBuffer));
      reader.readAsArrayBuffer(blob);
    });
  }

  it('dibuja al menos seis páginas sin coordenadas corruptas', async () => {
    serveRepoAssets();
    const raw = (
      await bytesOf(await buildQuividiCampaignPdfBlob(longCampaign()))
    ).toString('latin1');

    expect(raw).not.toContain('NaN');
    expect(raw).not.toContain('undefined');
    // El número de páginas se adapta al contenido: «Tiendas TOP» puede añadir
    // páginas de más cuando el listado no cabe en una sola.
    expect(
      (raw.match(/\/Type \/Page[^s]/g) ?? []).length,
    ).toBeGreaterThanOrEqual(6);
  });

  it('marca el día incompleto junto a su fecha, nunca en portada', async () => {
    serveRepoAssets();
    const input: QuividiCampaignReport = {
      ...report(),
      schemaVersion: 6,
      endDate: '2026-08-31',
      measuredEndDate: '2026-08-16',
      partialDate: '2026-08-16',
      partialUntil: '15:07',
    };
    const raw = (
      await bytesOf(await buildQuividiCampaignPdfBlob(input))
    ).toString('latin1');
    expect(raw).toContain('medido hasta 15:07');
    expect(raw).not.toContain('NaN');
    expect(raw).not.toContain('undefined');
    // Sin día incompleto no aparece la leyenda.
    const plain = (
      await bytesOf(await buildQuividiCampaignPdfBlob(report()))
    ).toString('latin1');
    expect(plain).not.toContain('medido hasta');
  });

  it('publica en portada una sola cifra, sin Retailer ni porcentajes protagonistas', async () => {
    serveRepoAssets();
    const input = longCampaign();
    // El PDF acota OTS a la franja operativa 10:00–22:00: la cifra de
    // portada sale de brandOperationalReport, no del total diario crudo.
    const summary = brandCampaignSummary(brandOperationalReport(input));
    const raw = (
      await bytesOf(await buildQuividiCampaignPdfBlob(input))
    ).toString('latin1');

    expect(raw).toContain(formatCount(summary.estimatedOts));
    expect(raw).toContain('IMPACTOS DE CAMPA');
    expect(raw).toContain('IMPACTOS PROMEDIO DIARIOS');
    // La marca no ve dwell time ni la sigla OTS en el PDF comercial.
    expect(raw).not.toContain('DWELL');
    expect(raw).not.toMatch(/\bOTS\b/);
    // Ya no hay campo Retailer ni cifras separadas de medido/extrapolado.
    expect(raw).not.toContain('RETAILER');
    expect(raw).not.toContain('OTS MEDIDOS');
    expect(raw).not.toContain('OTS EXTRAPOLADOS');
    // Nunca se nombra la plataforma de medición.
    expect(raw.toLowerCase()).not.toContain('quividi');
  });

  it('la cifra de portada excluye OTS medido fuera de 10:00–22:00, aunque el día completo lo incluya', async () => {
    serveRepoAssets();
    // Circuito de un solo par-día, completamente medido: sin huecos que
    // extrapolar, para que el total de portada sea exactamente la suma de
    // las horas dentro de la franja, sin ningún factor de por medio.
    const input: QuividiCampaignReport = {
      ...report(),
      startDate: '2026-08-11',
      endDate: '2026-08-11',
      coverage: {
        totalPairs: 1,
        mappedPairs: 1,
        percent: 100,
        bySupport: [
          {
            support: 'MUPI DIGITAL',
            totalPairs: 1,
            mappedPairs: 1,
            percent: 100,
          },
        ],
      },
      storeCoverage: { totalStores: 1, mappedStores: 1, percent: 100 },
      // El total diario (supportDays) incluye tráfico de madrugada, tal como
      // lo agrega Quividi por día completo (00:00–23:59).
      supportDays: [
        {
          date: '2026-08-11',
          storeNumber: '3',
          storeName: 'POLANCO',
          support: 'MUPI DIGITAL',
          configuredCameras: 2,
          measuredCameras: 1,
          status: 'complete',
          ots: 9_999, // incluye la madrugada; nunca debe verse en portada
          effectiveOts: 8_000,
          watchers: 900,
          publishedOts: 9_999,
          publishedEffectiveOts: 8_000,
          publishedWatchers: 900,
          attentionSeconds: 2.8,
          dwellSeconds: 22.4,
        },
      ],
      // La franja operativa sólo debe contar la hora 11 (dentro de 10–22).
      supportHours: [3, 11].map((hour) => ({
        date: '2026-08-11',
        hour,
        storeNumber: '3',
        storeName: 'POLANCO',
        support: 'MUPI DIGITAL',
        configuredCameras: 2,
        measuredCameras: 1,
        status: 'complete' as const,
        ots: hour === 3 ? 9_500 : 499,
        effectiveOts: hour === 3 ? 7_600 : 400,
        watchers: hour === 3 ? 850 : 50,
        publishedOts: hour === 3 ? 9_500 : 499,
        publishedEffectiveOts: hour === 3 ? 7_600 : 400,
        publishedWatchers: hour === 3 ? 850 : 50,
        attentionSeconds: 2.6,
        dwellSeconds: 20,
      })),
    };

    const raw = (
      await bytesOf(await buildQuividiCampaignPdfBlob(input))
    ).toString('latin1');

    expect(raw).toContain(formatCount(499));
    expect(raw).not.toContain(formatCount(9_999));
    expect(raw).not.toContain(formatCount(9_999 + 499));
  });

  it('publica en el pie de Evolución el % de tiendas con cámara vs. proyectadas', async () => {
    serveRepoAssets();
    const input = longCampaign();
    const coverage = brandCoverage(brandOperationalReport(input));
    const raw = (
      await bytesOf(await buildQuividiCampaignPdfBlob(input))
    ).toString('latin1');

    expect(raw).toContain(formatPercent(coverage.measuredPercent, 0));
    expect(raw).toContain(formatPercent(coverage.estimatedPercent, 0));
    expect(raw).toContain('tiendas con cámara');
    expect(raw).toContain('tiendas proyectadas');
  });

  it('publica los formatos del circuito sin incidencias de cámara', async () => {
    serveRepoAssets();
    const raw = (
      await bytesOf(await buildQuividiCampaignPdfBlob(longCampaign()))
    ).toString('latin1');

    expect(raw).toContain('FORMATOS');
    expect(raw).toContain('MUPI DIGITAL');
    expect(raw).toContain('Tiendas TOP');
    // El detalle operativo de cámaras se queda en el Excel.
    expect(raw).not.toContain('SIN C');
    expect(raw).not.toContain('MEDICIÓN PARCIAL');
  });

  it('cruza género y edad en la pirámide de audiencia', async () => {
    serveRepoAssets();
    const input = longCampaign();
    // La misma vista que pinta el PDF: franja operativa + relleno propio.
    const rows = brandGenderAge(
      brandGapFilledReport(brandOperationalReport(input)),
    );
    const raw = (
      await bytesOf(await buildQuividiCampaignPdfBlob(input))
    ).toString('latin1');

    expect(rows.length).toBeGreaterThan(0);
    expect(raw).toContain('MUJERES');
    expect(raw).toContain('HOMBRES');
    // Cada rango aparece con su peso por género, no sólo el total de edad.
    for (const row of rows.slice(0, 3)) {
      expect(raw).toContain(formatPercent(row.female, 0));
      expect(raw).toContain(formatPercent(row.male, 0));
    }
  });

  it('no se rompe sin fotografías, sin demografía ni sin detalle horario', async () => {
    globalThis.fetch = (async () =>
      ({ ok: false }) as Response) as typeof fetch;
    const bare: QuividiCampaignReport = {
      ...longCampaign(),
      demographics: [],
      supportHours: [],
    };
    const raw = (
      await bytesOf(await buildQuividiCampaignPdfBlob(bare))
    ).toString('latin1');

    expect(raw).not.toContain('NaN');
    expect(
      (raw.match(/\/Type \/Page[^s]/g) ?? []).length,
    ).toBeGreaterThanOrEqual(6);
    // El bloque horario se omite en lugar de dibujar ceros.
    expect(raw).toContain('no incluye detalle horario');
  });

  it('no se rompe con una campaña sin ninguna medición', async () => {
    globalThis.fetch = (async () =>
      ({ ok: false }) as Response) as typeof fetch;
    const empty: QuividiCampaignReport = {
      ...report(),
      supportDays: [],
      demographics: [],
      supportHours: [],
      coverage: { totalPairs: 0, mappedPairs: 0, percent: 0, bySupport: [] },
      storeCoverage: { totalStores: 0, mappedStores: 0, percent: 0 },
    };
    const raw = (
      await bytesOf(await buildQuividiCampaignPdfBlob(empty))
    ).toString('latin1');

    expect(raw).not.toContain('NaN');
    // Sin ninguna tienda medida, «Tiendas TOP» cae en su página de aviso: el
    // informe sigue teniendo exactamente las seis secciones base.
    expect((raw.match(/\/Type \/Page[^s]/g) ?? []).length).toBe(6);
    expect(raw).toContain('Ninguna tienda registró medición directa');
  });

  it('«Tiendas TOP» lista máximo 10 tiendas y cierra con el resto y el total', async () => {
    serveRepoAssets();
    const stores = Array.from({ length: 20 }, (_, index) => ({
      storeNumber: String(index + 1),
      storeName: index === 0 ? 'INSURGENTES' : `TIENDA ${index + 1}`,
    }));
    const dates = ['2026-08-11', '2026-08-12'];
    const many: QuividiCampaignReport = {
      ...report(),
      startDate: dates[0]!,
      endDate: dates[dates.length - 1]!,
      coverage: {
        totalPairs: 20,
        mappedPairs: 20,
        percent: 100,
        bySupport: [],
      },
      storeCoverage: { totalStores: 20, mappedStores: 20, percent: 100 },
      supportDays: dates.flatMap((date) =>
        stores.map((store) => ({
          date,
          ...store,
          support: 'MUPI DIGITAL',
          configuredCameras: 2,
          measuredCameras: 1,
          status: 'complete' as const,
          ots: 1000,
          effectiveOts: 800,
          watchers: 100,
          publishedOts: 1000,
          publishedEffectiveOts: 800,
          publishedWatchers: 100,
          attentionSeconds: 2.5,
          dwellSeconds: 18,
        })),
      ),
      cameraDays: dates.flatMap((date) => [
        {
          date,
          storeNumber: '1',
          storeName: 'INSURGENTES',
          support: 'MUPI DIGITAL',
          locationId: 1,
          locationName: 'CAM-1',
          boxId: null,
          siteId: null,
          active: true,
          lastSeen: null,
          durationSeconds: 36000,
          ots: 400,
          effectiveOts: 320,
          watchers: 40,
          attentionTenths: 10,
          dwellTenths: 180,
          status: 'complete' as const,
        },
        {
          date,
          storeNumber: '1',
          storeName: 'INSURGENTES',
          support: 'MUPI DIGITAL',
          locationId: 2,
          locationName: 'CAM-2',
          boxId: null,
          siteId: null,
          active: true,
          lastSeen: null,
          durationSeconds: 36000,
          ots: 600,
          effectiveOts: 480,
          watchers: 60,
          attentionTenths: 10,
          dwellTenths: 180,
          status: 'complete' as const,
        },
      ]),
    };

    const raw = (
      await bytesOf(await buildQuividiCampaignPdfBlob(many))
    ).toString('latin1');

    expect(raw).not.toContain('NaN');
    // 20 tiendas: sólo las 10 primeras, en una sola página; el resto va en
    // un renglón y el total cuadra con la portada.
    expect(raw).toContain('TIENDAS TOP');
    expect(raw).not.toContain('CONTINUACIÓN');
    expect(raw).not.toContain('TIENDA 20');
    const top = brandTopStores(many);
    expect(top.stores).toHaveLength(10);
    expect(top.restStores).toBe(10);
    expect(raw).toContain('Dem');
    expect(raw).toContain(`${formatCount(top.restOts)} impactos`);
    expect(raw).toContain(`${formatCount(top.totalOts)} impactos`);
    // El detalle operativo de Insurgentes (multi-cámara) no se publica en el
    // PDF comercial: es ruido técnico que no aporta a la marca.
    expect(raw).not.toContain('Insurgentes tiene dos cámaras');
  });

  it('no describe como franja continua horas de medición no consecutivas', async () => {
    serveRepoAssets();
    // Solo hay medición en 06h, 12h y 20h: ninguna ventana de horas de reloj
    // consecutivas puede formarse con estos datos. El bug reportado agrupaba
    // por posición en el arreglo (no por hora real) y describía esto como
    // una única franja continua «06:00 a 11:00».
    const sparse: QuividiCampaignReport = {
      ...report(),
      supportHours: [6, 12, 20].map((hour) => ({
        date: '2026-08-11',
        hour,
        storeNumber: '3',
        storeName: 'POLANCO',
        support: 'MUPI DIGITAL',
        configuredCameras: 2,
        measuredCameras: 1,
        status: 'complete' as const,
        ots: 1000,
        effectiveOts: 800,
        watchers: 90,
        publishedOts: 1000,
        publishedEffectiveOts: 800,
        publishedWatchers: 90,
        attentionSeconds: 2.6,
        dwellSeconds: 20,
      })),
    };

    const raw = (
      await bytesOf(await buildQuividiCampaignPdfBlob(sparse))
    ).toString('latin1');

    expect(raw).not.toContain('NaN');
    // 06h queda fuera de la franja operativa; las horas sin dato de la franja
    // se completan con el promedio propio, así que sí puede haber franja,
    // pero nunca una que arranque en una hora fuera de 10:00–22:00.
    expect(raw).not.toContain('La franja de 06:00 a 11:00');
  });
  it('cierra Chedraui OUT con conclusiones de día, franja, hora y público', async () => {
    serveRepoAssets();
    const blob = await buildQuividiCampaignPdfBlob({
      ...longCampaign(),
      retailerLabel: 'Chedraui',
    });
    if (process.env.QUIVIDI_PDF_DUMP)
      writeFileSync(process.env.QUIVIDI_PDF_DUMP, await bytesOf(blob));
    const raw = (await bytesOf(blob)).toString('latin1');

    expect(raw).not.toContain('NaN');
    expect(raw).not.toContain('undefined');
    expect(raw).toContain('Conclusiones de la campa');
    for (const label of ['HORA PICO', 'sucursales en el circuito']) {
      expect(raw).toContain(label);
    }
    // La cifra de portada ya no se repite como texto de relleno.
    expect(raw).not.toContain('se indican en la portada');
    expect(raw).not.toContain('flujo vinculado');
  });
});
