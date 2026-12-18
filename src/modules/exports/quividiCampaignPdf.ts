import type { jsPDF } from 'jspdf';
import type { QuividiCampaignReport } from '@/domain';
import {
  brandCampaignSummary,
  brandCoverage,
  brandDaily,
  brandGender,
  brandGenderAge,
  brandGenderByDay,
  brandHeader,
  brandHourlyDistribution,
  brandTopStores,
  brandOperationalReport,
  brandPartialDay,
  brandWeeklyEvolution,
  formatCivilDate,
  formatCount,
  formatPercent,
  partialDayLabel,
  weekStartOf,
  type BrandGenderDayPoint,
} from './quividiBrandReport';
import { brandGapFilledReport } from './quividiGapFill';
import { WEEKDAY_LABELS } from './quividiMarketingAnalytics';
import {
  BLUE,
  BLUE_LIGHT,
  CANVAS_H,
  CANVAS_W,
  GRAY_DARK,
  HAIR,
  MUTED,
  NAVY,
  PINK,
  PINK_PALE,
  SKY,
  WHITE,
  block,
  calendarIcon,
  clockIcon,
  eyeIcon,
  fade,
  paragraph,
  peopleIcon,
  photoCover,
  sparkline,
  stroke,
  text,
  textWidth,
  trendIcon,
  u,
  type AlphaStop,
} from './quividiPdfKit';

/**
 * Informe comercial de audiencia para marcas — formato A4 horizontal.
 *
 * Seis secciones, cada una con un solo visual protagonista: Portada,
 * Evolución, Audiencia, Horarios, Tiendas TOP y Cierre. No publica el
 * proveedor de medición, las métricas de mirada ni incidencias de cámara; ese
 * detalle vive en el Excel técnico, cuya hoja «Auditoría de cifras»
 * reconstruye paso a paso la cifra que aquí se publica.
 *
 * El maquetado está en píxeles de un lienzo A4 horizontal a 96 dpi
 * (1123 × 794) y `quividiPdfKit` lo traduce a milímetros. El número de
 * páginas se adapta al contenido: sólo «Tiendas TOP» puede añadir páginas de
 * más si el listado no cabe en una.
 */

const MIN_PAGE_COUNT = 6;
const M = 56;
const CONTENT_W = CANVAS_W - M * 2;

const LOGO_PATH = '/report-assets/instore-media-color.png';
const COVER_PHOTO_PATH = '/report-assets/liverpool-mupi-cover.jpg';
const CLOSING_PHOTO_PATH = '/report-assets/liverpool-banner-closing.jpg';
/** Mupi exterior Chedraui con un anuncio ficticio (ninguna marca real). */
const CHEDRAUI_CLOSING_PHOTO_PATH = '/report-assets/chedraui-mupi-closing.jpg';
/** Proporción real del logo (799×108 px), para no deformarlo al escalar. */
const LOGO_ASPECT = 799 / 108;

interface PdfAssets {
  logo: string | null;
  cover: string | null;
  closing: string | null;
  /** Foto del cierre Chedraui OUT; sin ella no se usa la de Liverpool. */
  chedrauiClosing?: string | null;
  fonts?: { normal: string; bold: string };
}

function brandAccent(doc: jsPDF) {
  return doc.getFontList().Roboto ? BLUE : PINK;
}

async function assetDataUrl(path: string): Promise<string | null> {
  if (typeof fetch !== 'function') return null;
  try {
    const response = await fetch(path);
    if (!response.ok) return null;
    const blob = await response.blob();
    if (typeof FileReader === 'undefined') return null;
    return await new Promise<string | null>((resolve) => {
      const reader = new FileReader();
      reader.onerror = () => resolve(null);
      reader.onload = () =>
        resolve(typeof reader.result === 'string' ? reader.result : null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

async function loadAssets(): Promise<PdfAssets> {
  const [logo, cover, closing, chedrauiClosing] = await Promise.all([
    assetDataUrl(LOGO_PATH),
    assetDataUrl(COVER_PHOTO_PATH),
    assetDataUrl(CLOSING_PHOTO_PATH),
    assetDataUrl(CHEDRAUI_CLOSING_PHOTO_PATH),
  ]);
  return { logo, cover, closing, chedrauiClosing };
}

/** Etiqueta corta de periodo para la cabecera: `Junio — Julio 2026`. */
function periodLabel(report: QuividiCampaignReport): string {
  const months = [
    'Enero',
    'Febrero',
    'Marzo',
    'Abril',
    'Mayo',
    'Junio',
    'Julio',
    'Agosto',
    'Septiembre',
    'Octubre',
    'Noviembre',
    'Diciembre',
  ];
  const from = report.startDate.split('-');
  const to = report.endDate.split('-');
  const fromMonth = months[Number(from[1]) - 1];
  const toMonth = months[Number(to[1]) - 1];
  if (!fromMonth || !toMonth) return '';
  if (fromMonth === toMonth && from[0] === to[0])
    return `${fromMonth} ${to[0]}`;
  return `${fromMonth} — ${toMonth} ${to[0]}`;
}

/** `2026-08-22` → `22/08`, para etiquetas de eje compactas. */
function shortCivilDate(value: string): string {
  const parts = value.split('-');
  if (parts.length !== 3) return value;
  return `${parts[2]}/${parts[1]}`;
}

function weekdayShort(date: string): string {
  const parsed = new Date(`${date}T12:00:00Z`);
  return Number.isNaN(parsed.getTime())
    ? ''
    : (WEEKDAY_LABELS[parsed.getUTCDay()] ?? '');
}

const WEEKDAY_FULL = [
  'Domingo',
  'Lunes',
  'Martes',
  'Miércoles',
  'Jueves',
  'Viernes',
  'Sábado',
] as const;

function logo(
  doc: jsPDF,
  assets: PdfAssets,
  x: number,
  y: number,
  h: number,
): void {
  const w = h * LOGO_ASPECT;
  if (assets.logo) {
    try {
      doc.addImage(
        assets.logo,
        'PNG',
        u(x),
        u(y),
        u(w),
        u(h),
        undefined,
        'FAST',
      );
      return;
    } catch {
      // Sin logotipo utilizable, el nombre lo sustituye.
    }
  }
  text(doc, 'in-Store Media', x, y + h * 0.8, {
    size: h * 0.55,
    bold: true,
    color: NAVY,
  });
}

/** Cabecera común: logo a la izquierda, campaña y vigencia a la derecha. */
function pageHeader(
  doc: jsPDF,
  assets: PdfAssets,
  report: QuividiCampaignReport,
): void {
  logo(doc, assets, M, 22, 22);
  text(doc, report.campaignName.toUpperCase(), CANVAS_W - M, 32, {
    size: 10,
    bold: true,
    color: brandAccent(doc),
    align: 'right',
    tracking: 1.6,
  });
  text(
    doc,
    `${formatCivilDate(report.startDate)} — ${formatCivilDate(report.endDate)} · ${brandHeader(report).days} días`,
    CANVAS_W - M,
    48,
    { size: 10, color: MUTED, align: 'right' },
  );
  block(doc, M, 66, CONTENT_W, 1, HAIR);
}

function pageFooter(
  doc: jsPDF,
  page: number,
  note: string,
  rightNote?: string,
): void {
  block(doc, M, CANVAS_H - 40, CONTENT_W, 1, HAIR);
  text(doc, 'in-Store Media', M, CANVAS_H - 20, {
    size: 9,
    bold: true,
    color: NAVY,
  });
  text(doc, note, M + 76, CANVAS_H - 20, {
    size: 8,
    color: MUTED,
    tracking: 1,
  });
  if (rightNote) {
    text(doc, rightNote, CANVAS_W - M - 32, CANVAS_H - 20, {
      size: 8,
      color: GRAY_DARK,
      align: 'right',
    });
  }
  block(doc, CANVAS_W - M - 24, CANVAS_H - 34, 24, 18, NAVY);
  text(doc, String(page).padStart(2, '0'), CANVAS_W - M - 12, CANVAS_H - 22, {
    size: 10,
    bold: true,
    color: WHITE,
    align: 'center',
  });
}

type IconFn = (
  doc: jsPDF,
  x: number,
  y: number,
  size: number,
  color: readonly [number, number, number],
) => void;

/** Barra rosa, rótulo de sección y un icono pequeño de apoyo. */
function eyebrow(doc: jsPDF, label: string, y: number, icon?: IconFn): void {
  block(doc, M, y, 20, 4, brandAccent(doc));
  text(doc, label, M + 30, y + 7, {
    size: 9.5,
    bold: true,
    color: brandAccent(doc),
    tracking: 1.4,
  });
  if (icon) {
    const labelW = textWidth(doc, label, 9.5, true) + label.length * 1.4;
    icon(doc, M + 30 + labelW + 10, y - 3, 13, brandAccent(doc));
  }
}

function sectionLabel(doc: jsPDF, label: string, x: number, y: number): void {
  text(doc, label, x, y, {
    size: 8.5,
    bold: true,
    color: MUTED,
    tracking: 1.1,
  });
}

function coverPage(
  doc: jsPDF,
  report: QuividiCampaignReport,
  assets: PdfAssets,
): void {
  const summary = brandCampaignSummary(report);
  const header = brandHeader(report);
  const daily = brandDaily(report);

  logo(doc, assets, M, 24, 28);
  block(doc, CANVAS_W - M - 26, 24, 26, 3, brandAccent(doc));
  text(doc, 'REPORTE DE CAMPAÑA', CANVAS_W - M, 40, {
    size: 9,
    bold: true,
    color: brandAccent(doc),
    align: 'right',
    tracking: 2.2,
  });
  text(doc, periodLabel(report), CANVAS_W - M, 56, {
    size: 10,
    bold: true,
    color: NAVY,
    align: 'right',
  });

  const LEFT_W = 615;
  const PHOTO_X = LEFT_W;
  const PHOTO_W = CANVAS_W - LEFT_W;
  const BODY_TOP = 82;

  // Panel de foto: a todo lo alto, sin desenfoque — el soporte debe
  // distinguirse con nitidez. El degradado sólo vela el lado del texto.
  if (assets.cover) {
    photoCover(
      doc,
      assets.cover,
      'JPEG',
      PHOTO_X,
      BODY_TOP,
      PHOTO_W,
      CANVAS_H - BODY_TOP,
      0.86,
      0.42,
    );
    const fromLeft: AlphaStop[] = [
      [0, 1],
      [0.18, 0.92],
      [0.34, 0.55],
      [0.52, 0.06],
      [0.62, 0],
    ];
    const fromBottom: AlphaStop[] = [
      [0, 0.5],
      [0.3, 0],
    ];
    fade(
      doc,
      PHOTO_X,
      BODY_TOP,
      PHOTO_W,
      CANVAS_H - BODY_TOP,
      NAVY,
      fromLeft,
      'left',
    );
    fade(
      doc,
      PHOTO_X,
      BODY_TOP,
      PHOTO_W,
      CANVAS_H - BODY_TOP,
      NAVY,
      fromBottom,
      'bottom',
    );
  } else {
    block(doc, PHOTO_X, BODY_TOP, PHOTO_W, CANVAS_H - BODY_TOP, NAVY);
  }
  block(doc, PHOTO_X + 36, CANVAS_H - 90, 30, 3, brandAccent(doc));
  text(doc, 'AUDIENCIAS REALES.', PHOTO_X + 36, CANVAS_H - 62, {
    size: 12,
    bold: true,
    color: WHITE,
    tracking: 1.6,
  });
  text(doc, 'OPORTUNIDADES REALES.', PHOTO_X + 36, CANVAS_H - 44, {
    size: 12,
    bold: true,
    color: WHITE,
    tracking: 1.6,
  });

  // Columna de datos.
  block(doc, M, 100, 22, 4, brandAccent(doc));
  text(doc, 'AUDIENCIA MEDIDA EN PUNTO DE VENTA', M, 122, {
    size: 10,
    bold: true,
    color: MUTED,
    tracking: 2.2,
  });
  text(doc, report.campaignName.toUpperCase(), M, 158, {
    size: 34,
    bold: true,
    color: NAVY,
  });
  text(
    doc,
    `Circuito Liverpool · ${header.totalStores} tiendas · ${header.supports.join(' · ') || 'Pantallas In-Store'}`,
    M,
    182,
    { size: 12, color: MUTED },
  );
  block(doc, M, 198, LEFT_W - M - 40, 1, HAIR);

  const hero = formatCount(summary.estimatedOts);
  text(doc, hero, M, 292, { size: 78, bold: true, color: NAVY });
  const heroW = textWidth(doc, hero, 78, true);
  if (daily.length >= 2) {
    sparkline(
      doc,
      daily.map((point) => point.estimatedOts),
      M + heroW + 18,
      248,
      110,
      32,
      SKY,
      BLUE,
    );
  }
  block(doc, M, 306, 20, 3, brandAccent(doc));
  text(doc, 'IMPACTOS DE CAMPAÑA', M + 30, 314, {
    size: 10.5,
    bold: true,
    color: NAVY,
    tracking: 1.4,
  });

  const statsY = 366;
  const stats: Array<[IconFn, string, string]> = [
    [eyeIcon, formatCount(summary.dailyAverage), 'IMPACTOS PROMEDIO DIARIOS'],
    [
      calendarIcon,
      `${formatCivilDate(report.startDate)} — ${formatCivilDate(report.endDate)}`,
      `VIGENCIA · ${header.days} DÍAS`,
    ],
  ];
  const statColW = (LEFT_W - M - 40) / stats.length;
  stats.forEach(([icon, value, label], index) => {
    const x = M + index * statColW;
    const accent = BLUE;
    if (index > 0) block(doc, x - 14, statsY - 4, 1, 62, HAIR);
    icon(doc, x, statsY, 16, accent);
    let valueSize = 22;
    const maxW = statColW - 30;
    while (valueSize > 12 && textWidth(doc, value, valueSize, true) > maxW) {
      valueSize -= 1;
    }
    text(doc, value, x, statsY + 44, {
      size: valueSize,
      bold: true,
      color: accent === brandAccent(doc) ? brandAccent(doc) : NAVY,
    });
    text(doc, label, x, statsY + 58, {
      size: 8.5,
      bold: true,
      color: accent,
      tracking: 1,
    });
  });

  text(doc, 'FORMATOS', M, 464, {
    size: 9,
    bold: true,
    color: MUTED,
    tracking: 1.2,
  });
  text(doc, header.supports.join(' · ') || 'Pantallas In-Store', M + 62, 464, {
    size: 12,
    bold: true,
    color: NAVY,
  });

  block(doc, CANVAS_W - M - 24, CANVAS_H - 34, 24, 18, NAVY);
  text(doc, '01', CANVAS_W - M - 12, CANVAS_H - 22, {
    size: 10,
    bold: true,
    color: WHITE,
    align: 'center',
  });
}

/** Techo redondeado del eje, para que la barra más alta no toque el borde. */
function niceCeiling(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 1;
  const magnitude = 10 ** Math.floor(Math.log10(value));
  const normalized = value / magnitude;
  const step = [1, 1.25, 1.5, 2, 2.5, 3, 4, 5, 7.5, 10].find(
    (candidate) => normalized <= candidate,
  );
  return (step ?? 10) * magnitude;
}

/** `1,120,000` → `1.12M`; `920,000` → `920K`. Etiquetas cortas sobre barra. */
function compact(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(2)}M`;
  if (value >= 1_000) return `${Math.round(value / 1_000)}K`;
  return formatCount(value);
}

interface EvolutionPoint {
  value: number;
  top: string;
  bottom: string;
  emphasis?: boolean;
  /** Leyenda bajo la fecha (día incompleto). */
  note?: string;
}

/** Barras finas (≤26px), con valor rotulado y sin rejillas: la etiqueta ya lo dice todo. */
function drawEvolutionChart(
  doc: jsPDF,
  points: EvolutionPoint[],
  x: number,
  y: number,
  w: number,
  h: number,
): void {
  if (points.length === 0) {
    text(doc, 'Sin datos de evolución para esta vigencia.', x, y + 40, {
      size: 11,
      color: MUTED,
    });
    return;
  }
  const chartH = h - 40;
  const max = niceCeiling(Math.max(1, ...points.map((point) => point.value)));
  const slotW = w / points.length;
  const barW = Math.max(3, Math.min(26, slotW * 0.62));
  const peak = points.reduce(
    (best, point) => (point.value > best.value ? point : best),
    points[0]!,
  );

  points.forEach((point, index) => {
    const barX = x + (index + 0.5) * slotW - barW / 2;
    const barH = (point.value / max) * chartH;
    const isPeak = point.value === peak.value && point.value > 0;
    block(
      doc,
      barX,
      y + chartH - barH,
      barW,
      Math.max(1, barH),
      isPeak ? brandAccent(doc) : BLUE,
    );
    text(doc, compact(point.value), barX + barW / 2, y + chartH - barH - 6, {
      size: 8.5,
      bold: isPeak,
      color: isPeak ? brandAccent(doc) : NAVY,
      align: 'center',
    });
    if (point.top) {
      text(doc, point.top, barX + barW / 2, y + chartH + 16, {
        size: 8.5,
        bold: isPeak,
        color: isPeak ? brandAccent(doc) : NAVY,
        align: 'center',
      });
    }
    text(
      doc,
      point.bottom,
      barX + barW / 2,
      y + chartH + (point.top ? 28 : 16),
      { size: 7.5, color: isPeak ? brandAccent(doc) : MUTED, align: 'center' },
    );
    if (point.note) {
      // El día incompleto siempre es el último: se alinea a la derecha de su
      // barra para no invadir el rótulo de los días anteriores.
      const last = index === points.length - 1;
      text(
        doc,
        point.note,
        last ? barX + barW : barX + barW / 2,
        y + chartH + (point.top ? 40 : 28),
        { size: 7, color: MUTED, align: last ? 'right' : 'center' },
      );
    }
  });
  block(doc, x, y + chartH, w, 1, NAVY);
}

function topWeekdayLabel(
  daily: ReturnType<typeof brandDaily>,
): { label: string; ots: number } | null {
  if (daily.length === 0) return null;
  const totals = new Map<number, number>();
  // El día incompleto no compite: todavía no termina.
  for (const point of daily.filter((item) => item.partialUntil === undefined)) {
    const parsed = new Date(`${point.date}T12:00:00Z`);
    if (Number.isNaN(parsed.getTime())) continue;
    const day = parsed.getUTCDay();
    totals.set(day, (totals.get(day) ?? 0) + point.estimatedOts);
  }
  const best = Array.from(totals.entries()).sort((a, b) => b[1] - a[1])[0];
  if (!best) return null;
  const label = WEEKDAY_FULL[best[0]];
  return label ? { label, ots: best[1] } : null;
}

/** Día concreto con más OTS ajustados (para el rótulo del pico en el eje). */
function peakDay(
  daily: ReturnType<typeof brandDaily>,
): { date: string; ots: number } | null {
  if (daily.length === 0) return null;
  const best = daily.reduce(
    (top, point) => (point.estimatedOts > top.estimatedOts ? point : top),
    daily[0]!,
  );
  return { date: best.date, ots: best.estimatedOts };
}

/** % de diferencia entre el promedio de fin de semana y el de entre semana. */
function weekendDelta(daily: ReturnType<typeof brandDaily>): number | null {
  let weekendSum = 0;
  let weekendCount = 0;
  let weekdaySum = 0;
  let weekdayCount = 0;
  for (const point of daily.filter((item) => item.partialUntil === undefined)) {
    const parsed = new Date(`${point.date}T12:00:00Z`);
    if (Number.isNaN(parsed.getTime())) continue;
    const day = parsed.getUTCDay();
    if (day === 0 || day === 6) {
      weekendSum += point.estimatedOts;
      weekendCount += 1;
    } else {
      weekdaySum += point.estimatedOts;
      weekdayCount += 1;
    }
  }
  if (weekendCount === 0 || weekdayCount === 0) return null;
  const weekendAvg = weekendSum / weekendCount;
  const weekdayAvg = weekdaySum / weekdayCount;
  if (weekdayAvg <= 0) return null;
  return ((weekendAvg - weekdayAvg) / weekdayAvg) * 100;
}

function evolutionPage(
  doc: jsPDF,
  report: QuividiCampaignReport,
  assets: PdfAssets,
): void {
  pageHeader(doc, assets, report);
  const header = brandHeader(report);
  const summary = brandCampaignSummary(report);
  const coverage = brandCoverage(report);
  const useWeekly = header.days > 28;
  const daily = brandDaily(report);

  eyebrow(doc, '01 · EVOLUCIÓN', 88, trendIcon);
  text(doc, 'Cómo evolucionó la audiencia', M, 122, {
    size: 24,
    bold: true,
    color: NAVY,
  });

  sectionLabel(
    doc,
    useWeekly
      ? 'IMPACTOS POR SEMANA DE CAMPAÑA'
      : 'IMPACTOS POR DÍA DE CAMPAÑA',
    M,
    166,
  );

  const points: EvolutionPoint[] = useWeekly
    ? brandWeeklyEvolution(report).map((week, index) => ({
        value: week.estimatedOts,
        top: `Sem. ${index + 1}`,
        bottom: `${shortCivilDate(week.weekStart)}–${shortCivilDate(week.weekEnd)}`,
        ...(week.partialUntil !== undefined
          ? { note: partialDayLabel(week.partialUntil) }
          : {}),
      }))
    : daily.map((point) => ({
        value: point.estimatedOts,
        top: weekdayShort(point.date),
        bottom: point.label,
        ...(point.partialUntil !== undefined
          ? { note: partialDayLabel(point.partialUntil) }
          : {}),
      }));

  drawEvolutionChart(doc, points, M, 190, CONTENT_W, 250);

  // Conclusiones, no metodología: lo que la marca necesita saber.
  const conclusions: Array<[string, string]> = [
    [formatCount(summary.dailyAverage), 'IMPACTOS PROMEDIO / DÍA'],
    [formatCount(summary.dailyPerStore), 'IMPACTOS PROMEDIO / DÍA / TIENDA'],
  ];
  const peak = peakDay(daily);
  if (peak) {
    conclusions.push([
      weekdayShort(peak.date)
        ? `${WEEKDAY_FULL[new Date(`${peak.date}T12:00:00Z`).getUTCDay()]}`
        : peak.date,
      `DÍA PICO · ${compact(peak.ots)} IMPACTOS`,
    ]);
  }
  const delta = weekendDelta(daily);
  if (delta !== null) {
    conclusions.push([
      `${delta >= 0 ? '+' : ''}${Math.round(delta)}%`,
      'FIN DE SEMANA VS. ENTRE SEMANA',
    ]);
  }

  const rowY = 490;
  const colW = CONTENT_W / conclusions.length;
  conclusions.forEach(([value, label], index) => {
    const x = M + index * colW;
    if (index > 0) block(doc, x - 12, rowY - 4, 1, 46, HAIR);
    const accent = label.startsWith('DÍA PICO') ? brandAccent(doc) : BLUE;
    text(doc, value, x, rowY + 22, { size: 21, bold: true, color: NAVY });
    text(doc, label, x, rowY + 36, {
      size: 8.5,
      bold: true,
      color: accent,
      tracking: 0.8,
    });
  });

  const periods =
    report.campaignPeriods?.filter(({ start }) =>
      daily.some((point) => point.date >= start),
    ) ?? [];
  for (
    let offset = 0;
    periods.length > 1 && offset < periods.length;
    offset += 4
  ) {
    if (offset > 0) {
      doc.addPage();
      pageHeader(doc, assets, report);
    }
    const top = offset === 0 ? 597 : 148;
    text(doc, 'IMPACTOS POR CATORCENA', M, top, {
      size: 12,
      bold: true,
      color: BLUE,
    });
    periods
      .slice(offset, offset + 4)
      .forEach(({ start, end, label }, index) => {
        const rows = daily.filter(({ date }) => date >= start && date <= end);
        const impacts = rows.reduce(
          (sum, point) => sum + point.estimatedOts,
          0,
        );
        const x = M + (index * CONTENT_W) / 4;
        text(doc, label, x, top + 27, { size: 11, color: MUTED });
        text(doc, formatCount(impacts), x, top + 54, { size: 21, bold: true });
        text(
          doc,
          `${shortCivilDate(start)}–${shortCivilDate(end)} · ${rows.length} días al corte`,
          x,
          top + 75,
          { size: 10, color: MUTED },
        );
      });
  }

  pageFooter(
    doc,
    doc.getNumberOfPages(),
    'AUDIENCIAS REALES. OPORTUNIDADES REALES.',
    report.retailerLabel === 'Chedraui'
      ? 'Circuito Chedraui OUT'
      : `${formatPercent(coverage.measuredPercent, 0)} tiendas con cámara · ${formatPercent(coverage.estimatedPercent, 0)} tiendas proyectadas`,
  );
}

/** Reagrupa la composición diaria por género en semanas naturales, ponderando por watchers del día. */
function bucketGenderWeekly(
  points: readonly BrandGenderDayPoint[],
): BrandGenderDayPoint[] {
  const weeks = new Map<string, BrandGenderDayPoint[]>();
  for (const point of points) {
    const key = weekStartOf(point.date);
    const bucket = weeks.get(key) ?? [];
    bucket.push(point);
    weeks.set(key, bucket);
  }
  return Array.from(weeks.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([weekStart, bucket]) => {
      const totalWatchers = bucket.reduce((sum, p) => sum + p.totalWatchers, 0);
      const weighted = (field: 'female' | 'male' | 'unknown') =>
        totalWatchers > 0
          ? bucket.reduce((sum, p) => sum + p[field] * p.totalWatchers, 0) /
            totalWatchers
          : 0;
      const partial = bucket.find((p) => p.partialUntil !== undefined);
      return {
        date: weekStart,
        female: weighted('female'),
        male: weighted('male'),
        unknown: weighted('unknown'),
        totalWatchers,
        ...(partial ? { partialUntil: partial.partialUntil } : {}),
      };
    });
}

function audiencePage(
  doc: jsPDF,
  report: QuividiCampaignReport,
  assets: PdfAssets,
): void {
  pageHeader(doc, assets, report);
  const header = brandHeader(report);
  const genderByDay = brandGenderByDay(report);
  const genderPoints =
    header.days > 28 ? bucketGenderWeekly(genderByDay) : genderByDay;
  const pyramid = brandGenderAge(report).slice(0, 4);

  eyebrow(doc, '02 · AUDIENCIA', 88, peopleIcon);
  text(doc, 'Quién vio la campaña', M, 122, {
    size: 24,
    bold: true,
    color: NAVY,
  });

  // El género de portada sale de `brandGender` (todo el público, incluido el
  // no identificado), no de la pirámide: ésta sólo cruza los géneros
  // conocidos y ya está renormalizada a 100, así que derivar el «no
  // identificado» de ahí siempre daría cero.
  const genderShares = brandGender(report);
  const shareFor = (label: string) =>
    genderShares.find((item) => item.label === label)?.share ?? 0;
  const femaleTotal = shareFor('Femenino');
  const maleTotal = shareFor('Masculino');
  const unknownTotal = shareFor('Desconocido');
  const headline: Array<[string, string, readonly [number, number, number]]> = [
    [formatPercent(femaleTotal, 0), 'MUJERES', brandAccent(doc)],
    [formatPercent(maleTotal, 0), 'HOMBRES', BLUE],
    [formatPercent(unknownTotal, 0), 'NO IDENTIF.', GRAY_DARK],
  ];
  let headX = CANVAS_W - M;
  [...headline].reverse().forEach(([value, label, color]) => {
    text(doc, label, headX, 108, {
      size: 8.5,
      bold: true,
      color: MUTED,
      align: 'right',
      tracking: 0.8,
    });
    text(doc, value, headX, 96, {
      size: 22,
      bold: true,
      color,
      align: 'right',
    });
    headX -= Math.max(textWidth(doc, value, 22, true), 60) + 28;
  });

  // Hero: la pirámide, centrada y con aire.
  const axis = CANVAS_W / 2;
  const labelHalf = 110;
  const maxBar = 200;
  const peak = Math.max(
    ...pyramid.map((row) => Math.max(row.female, row.male)),
    1,
  );
  text(doc, 'MUJERES', axis - labelHalf - 8, 158, {
    size: 9,
    bold: true,
    color: brandAccent(doc),
    align: 'right',
    tracking: 1.2,
  });
  text(doc, 'HOMBRES', axis + labelHalf + 8, 158, {
    size: 9,
    bold: true,
    color: BLUE,
    tracking: 1.2,
  });

  if (pyramid.length === 0) {
    text(doc, 'Sin datos demográficos en el periodo', axis, 220, {
      size: 11,
      color: MUTED,
      align: 'center',
    });
  } else {
    pyramid.forEach((row, index) => {
      const y = 178 + index * 42;
      const femaleW = (row.female / peak) * maxBar;
      const maleW = (row.male / peak) * maxBar;
      if (femaleW > 0)
        block(
          doc,
          axis - labelHalf - femaleW,
          y,
          femaleW,
          24,
          brandAccent(doc),
        );
      if (maleW > 0) block(doc, axis + labelHalf, y, maleW, 24, BLUE);
      text(
        doc,
        formatPercent(row.female, 0),
        axis - labelHalf - femaleW - 8,
        y + 17,
        {
          size: 13,
          bold: true,
          color: NAVY,
          align: 'right',
        },
      );
      text(
        doc,
        formatPercent(row.male, 0),
        axis + labelHalf + maleW + 8,
        y + 17,
        {
          size: 13,
          bold: true,
          color: NAVY,
        },
      );
      text(doc, row.age, axis, y + 17, {
        size: 10.5,
        color: MUTED,
        align: 'center',
      });
    });

    const top = pyramid[0]!;
    const topShare = Math.round(top.female + top.male);
    const pillLabel = `${topShare}% de la audiencia está en el rango "${top.age}"`;
    const pillW = textWidth(doc, pillLabel, 12) + 44;
    block(doc, axis - pillW / 2, 340, pillW, 30, PINK_PALE);
    text(doc, pillLabel, axis, 359, { size: 12, color: NAVY, align: 'center' });
  }

  // Secundario y discreto: la tendencia diaria, en línea — nunca apilada.
  sectionLabel(doc, 'COMPOSICIÓN POR GÉNERO — EVOLUCIÓN DÍA A DÍA (%)', M, 420);
  if (genderPoints.length === 0) {
    text(doc, 'Sin datos demográficos en el periodo', M, 460, {
      size: 10.5,
      color: MUTED,
    });
  } else {
    const chartX = M;
    const chartY = 434;
    const chartW = CONTENT_W - 140;
    const chartH = 96;
    const maleSeries = genderPoints.map((p) => p.male);
    const femaleSeries = genderPoints.map((p) => p.female);
    // Dominio compartido: mujeres y hombres deben leerse en la misma escala,
    // o una diferencia de medio punto se dibuja como un zigzag violento.
    const combined = [...maleSeries, ...femaleSeries];
    const domainMin = Math.min(...combined);
    const domainMax = Math.max(...combined);
    const pad = Math.max(1, (domainMax - domainMin) * 0.2);
    const domain: [number, number] = [domainMin - pad, domainMax + pad];
    sparkline(
      doc,
      maleSeries,
      chartX,
      chartY,
      chartW,
      chartH,
      BLUE,
      BLUE,
      domain,
    );
    sparkline(
      doc,
      femaleSeries,
      chartX,
      chartY,
      chartW,
      chartH,
      brandAccent(doc),
      brandAccent(doc),
      domain,
    );
    const last = genderPoints[genderPoints.length - 1]!;
    text(
      doc,
      `${formatPercent(last.female, 0)} mujeres`,
      chartX + chartW + 14,
      chartY + 24,
      { size: 10.5, bold: true, color: brandAccent(doc) },
    );
    text(
      doc,
      `${formatPercent(last.male, 0)} hombres`,
      chartX + chartW + 14,
      chartY + 60,
      { size: 10.5, bold: true, color: BLUE },
    );
    const first = genderPoints[0]!;
    text(doc, shortCivilDate(first.date), chartX, chartY + chartH + 16, {
      size: 8,
      color: MUTED,
    });
    text(
      doc,
      shortCivilDate(last.date),
      chartX + chartW,
      chartY + chartH + 16,
      {
        size: 8,
        color: MUTED,
        align: 'right',
      },
    );
    if (last.partialUntil !== undefined) {
      text(
        doc,
        partialDayLabel(last.partialUntil),
        chartX + chartW,
        chartY + chartH + 28,
        { size: 7, color: MUTED, align: 'right' },
      );
    }
  }

  pageFooter(
    doc,
    doc.getNumberOfPages(),
    'AUDIENCIAS REALES. OPORTUNIDADES REALES.',
  );
}

/** Barras finas de distribución horaria, con el pico resaltado. */
function drawHourlyChart(
  doc: jsPDF,
  points: ReturnType<typeof brandHourlyDistribution>,
  x: number,
  y: number,
  w: number,
  h: number,
  peakHour: number | null,
): void {
  const max = niceCeiling(Math.max(1, ...points.map((point) => point.share)));
  const slotW = w / points.length;
  const barW = Math.max(4, Math.min(26, slotW * 0.6));

  points.forEach((point, index) => {
    const barX = x + (index + 0.5) * slotW - barW / 2;
    const barH = (point.share / max) * h;
    const isPeak = point.hour === peakHour;
    block(
      doc,
      barX,
      y + h - barH,
      barW,
      Math.max(1, barH),
      isPeak ? brandAccent(doc) : BLUE,
    );
    text(
      doc,
      `${Math.round(point.share)}%`,
      barX + barW / 2,
      y + h - barH - 6,
      {
        size: 8.5,
        bold: isPeak,
        color: isPeak ? brandAccent(doc) : NAVY,
        align: 'center',
      },
    );
    text(
      doc,
      `${String(point.hour).padStart(2, '0')}h`,
      barX + barW / 2,
      y + h + 16,
      {
        size: 8,
        bold: isPeak,
        color: isPeak ? brandAccent(doc) : MUTED,
        align: 'center',
      },
    );
  });
  block(doc, x, y + h, w, 1, NAVY);
}

function topHourLabel(
  hourly: ReturnType<typeof brandHourlyDistribution>,
): number | null {
  if (hourly.length === 0) return null;
  const best = hourly.reduce(
    (top, point) => (point.share > top.share ? point : top),
    hourly[0]!,
  );
  return best.hour;
}

/**
 * Ventana de horas de reloj consecutivas con mayor concentración de OTS
 * observados. `hourly` puede traer huecos (horas sin ninguna medición se
 * omiten en `brandHourlyDistribution`), así que la ventana se arma por hora
 * real, no por posición en el arreglo: dos entradas contiguas en `hourly`
 * pueden corresponder a horas no consecutivas del reloj (p. ej. 14h y 20h) y
 * no deben tratarse como una franja continua.
 */
function peakWindow(
  hourly: ReturnType<typeof brandHourlyDistribution>,
  windowSize = 5,
): { startHour: number; endHour: number; percent: number } | null {
  if (hourly.length === 0) return null;
  const byHour = new Map(hourly.map((point) => [point.hour, point.share]));
  const size = Math.min(windowSize, hourly.length);
  let bestStart: number | null = null;
  let bestSum = -1;
  for (const point of hourly) {
    const startHour = point.hour;
    let sum = 0;
    let complete = true;
    for (let offset = 0; offset < size; offset += 1) {
      const share = byHour.get(startHour + offset);
      if (share === undefined) {
        complete = false;
        break;
      }
      sum += share;
    }
    if (complete && sum > bestSum) {
      bestSum = sum;
      bestStart = startHour;
    }
  }
  if (bestStart === null) return null;
  return { startHour: bestStart, endHour: bestStart + size, percent: bestSum };
}

function horariosPage(
  doc: jsPDF,
  report: QuividiCampaignReport,
  assets: PdfAssets,
): void {
  pageHeader(doc, assets, report);
  const hourly = brandHourlyDistribution(report);
  const peak = topHourLabel(hourly);
  const window = peakWindow(hourly);

  eyebrow(doc, '03 · HORARIOS', 88, clockIcon);
  text(doc, 'Cuándo te vio tu público', M, 122, {
    size: 24,
    bold: true,
    color: NAVY,
  });

  if (peak !== null) {
    text(doc, `${String(peak).padStart(2, '0')}:00 h`, CANVAS_W - M, 108, {
      size: 22,
      bold: true,
      color: brandAccent(doc),
      align: 'right',
    });
    text(doc, 'HORA DE MAYOR TRÁNSITO', CANVAS_W - M, 122, {
      size: 8.5,
      bold: true,
      color: MUTED,
      align: 'right',
      tracking: 0.8,
    });
  }

  if (window) {
    paragraph(
      doc,
      `La franja de ${String(window.startHour).padStart(2, '0')}:00 a ${String(window.endHour).padStart(2, '0')}:00 h concentra ${formatPercent(window.percent, 0)} de los impactos de la campaña.`,
      M,
      158,
      680,
      { size: 12.5, color: NAVY, lineHeight: 17 },
    );
  }

  if (hourly.length === 0) {
    paragraph(
      doc,
      'El reporte de esta campaña no incluye detalle horario, por lo que no se publica el reparto por hora.',
      M,
      210,
      CONTENT_W,
      { size: 11.5, lineHeight: 17 },
    );
  } else {
    drawHourlyChart(doc, hourly, M, 220, CONTENT_W, 400, peak);
  }

  pageFooter(
    doc,
    doc.getNumberOfPages(),
    'AUDIENCIAS REALES. OPORTUNIDADES REALES.',
  );
}

function topStoresPage(
  doc: jsPDF,
  report: QuividiCampaignReport,
  assets: PdfAssets,
): void {
  const top = brandTopStores(report);
  const stores = top.stores;

  if (stores.length === 0) {
    pageHeader(doc, assets, report);
    eyebrow(doc, '04 · TIENDAS TOP', 88);
    text(doc, 'Tiendas TOP', M, 130, { size: 30, bold: true, color: NAVY });
    paragraph(
      doc,
      'Ninguna tienda registró medición directa durante esta vigencia.',
      M,
      168,
      CONTENT_W,
      { size: 11.5, lineHeight: 17 },
    );
    pageFooter(
      doc,
      doc.getNumberOfPages(),
      'AUDIENCIAS REALES. OPORTUNIDADES REALES.',
    );
    return;
  }

  const maxOts = stores[0]!.adjustedOts || 1;

  pageHeader(doc, assets, report);
  eyebrow(doc, '04 · TIENDAS TOP', 88);
  text(doc, 'Tiendas TOP', M, 130, { size: 30, bold: true, color: NAVY });
  const partial = brandPartialDay(report);
  text(
    doc,
    partial
      ? `Las ${stores.length} tiendas con más impactos de la campaña. Incluye el ${formatCivilDate(partial.date)} · ${partialDayLabel(partial.until)}.`
      : `Las ${stores.length} tiendas con más impactos de la campaña.`,
    M,
    152,
    { size: 11, color: MUTED },
  );
  const bodyTop = 190;
  // Hasta 10 renglones + el cierre caben en una página sin encimarse.
  const rowH = 46;
  const barAreaX = M + 236;
  // Sin columna de dwell time: la barra sólo reserva espacio para su cifra.
  const barAreaW = CONTENT_W - 236 - 90;
  stores.forEach((store, index) => {
    const rank = index + 1;
    const rowY = bodyTop + index * rowH;
    const accent = rank === 1 ? brandAccent(doc) : BLUE;
    text(doc, String(rank).padStart(2, '0'), M, rowY + 18, {
      size: 18,
      bold: true,
      color: rank === 1 ? PINK_PALE : HAIR,
    });
    text(doc, store.storeName, M + 46, rowY + 15, {
      size: 13,
      bold: true,
      color: NAVY,
    });
    const barW = Math.max(4, (store.adjustedOts / maxOts) * barAreaW);
    block(doc, barAreaX, rowY, barW, 20, accent);
    text(doc, formatCount(store.adjustedOts), barAreaX + barW + 10, rowY + 15, {
      size: 12.5,
      bold: true,
      color: NAVY,
    });

    if (index < stores.length - 1) {
      block(doc, M, rowY + rowH - 12, CONTENT_W, 1, HAIR);
    }
  });

  // Cierre: el resto del universo y el total, que es la cifra de portada.
  let closeY = bodyTop + stores.length * rowH + 6;
  block(doc, M, closeY - 10, CONTENT_W, 1, NAVY);
  if (top.restStores > 0 && top.restOts > 0) {
    const label = top.restStores === 1 ? 'tienda' : 'tiendas';
    text(
      doc,
      `Demás universo de tiendas (${formatCount(top.restStores)} ${label})`,
      M + 46,
      closeY + 10,
      { size: 12, color: NAVY },
    );
    text(
      doc,
      `${formatCount(top.restOts)} impactos`,
      CANVAS_W - M,
      closeY + 10,
      {
        align: 'right',
        size: 12,
        bold: true,
        color: NAVY,
      },
    );
    closeY += 26;
  }
  text(doc, 'Total de la campaña', M + 46, closeY + 10, {
    size: 12.5,
    bold: true,
    color: brandAccent(doc),
  });
  text(
    doc,
    `${formatCount(top.totalOts)} impactos`,
    CANVAS_W - M,
    closeY + 10,
    {
      align: 'right',
      size: 12.5,
      bold: true,
      color: brandAccent(doc),
    },
  );

  pageFooter(
    doc,
    doc.getNumberOfPages(),
    'AUDIENCIAS REALES. OPORTUNIDADES REALES.',
  );
}

function closingPage(
  doc: jsPDF,
  report: QuividiCampaignReport,
  assets: PdfAssets,
): void {
  pageHeader(doc, assets, report);
  const daily = brandDaily(report);
  const hourly = brandHourlyDistribution(report);
  const pyramid = brandGenderAge(report);

  const LEFT_W = 615;

  block(doc, M, 90, 20, 4, brandAccent(doc));
  text(doc, '05 · CIERRE', M + 30, 97, {
    size: 9.5,
    bold: true,
    color: brandAccent(doc),
    tracking: 1.4,
  });
  text(doc, 'Cómo aprovechar estos resultados', M, 130, {
    size: 22,
    bold: true,
    color: NAVY,
  });

  const recommendations: Array<[string, string]> = [];
  const weekday = topWeekdayLabel(daily);
  if (weekday) {
    // «Lunes/Martes/Miércoles/Jueves/Viernes» ya son invariables en plural
    // («los lunes»); sólo «sábado/domingo» toman «-s» («los sábados»).
    const singular = weekday.label.toLowerCase();
    const plural = singular.endsWith('s') ? singular : `${singular}s`;
    recommendations.push([
      'Refuerza el día de mayor audiencia',
      `Los ${plural} concentran la mayor proporción de impactos de la campaña. Si el calendario lo permite, prioriza ahí el material con la oferta principal.`,
    ]);
  }
  const peakHour = topHourLabel(hourly);
  if (peakHour !== null) {
    recommendations.push([
      'Aprovecha la franja de mayor tránsito',
      `La hora ${String(peakHour).padStart(2, '0')}:00 concentra la mayor proporción de impactos de la campaña; es una referencia útil para calendarizar activaciones puntuales.`,
    ]);
  }
  const topAge = pyramid[0]?.age;
  if (topAge) {
    recommendations.push([
      'Habla al público que efectivamente llega',
      `${topAge} es el rango de edad con mayor presencia observada. Es una buena referencia para el tono creativo de la próxima campaña.`,
    ]);
  }
  if (recommendations.length === 0) {
    recommendations.push([
      'Resultado agregado del circuito',
      'Esta vigencia no reunió suficiente detalle horario o demográfico para desglosar recomendaciones puntuales.',
    ]);
  }

  recommendations.slice(0, 3).forEach(([title, body], index) => {
    const y = 200 + index * 96;
    text(doc, String(index + 1).padStart(2, '0'), M, y + 22, {
      size: 22,
      bold: true,
      color: brandAccent(doc),
    });
    block(doc, M + 34, y - 4, 1, 54, HAIR);
    text(doc, title, M + 52, y + 8, { size: 13, bold: true, color: NAVY });
    paragraph(doc, body, M + 52, y + 28, LEFT_W - M - 52, {
      size: 10.5,
      lineHeight: 15,
    });
  });

  // Cortinilla: panel de foto a todo lo alto, simétrico con la portada.
  const PHOTO_X = LEFT_W;
  const PHOTO_W = CANVAS_W - LEFT_W;
  if (assets.closing) {
    photoCover(
      doc,
      assets.closing,
      'JPEG',
      PHOTO_X,
      0,
      PHOTO_W,
      CANVAS_H,
      0.47,
      0.45,
    );
    // Esta foto trae un pilar gráfico de alto contraste cerca del texto de
    // cierre: se ensombrece más terreno que en portada para que la frase se
    // lea encima sin perder por completo el soporte, que sigue nítido y
    // reconocible en el último tercio del panel.
    const fromLeft: AlphaStop[] = [
      [0, 1],
      [0.22, 0.95],
      [0.4, 0.72],
      [0.58, 0.26],
      [0.7, 0],
    ];
    fade(doc, PHOTO_X, 0, PHOTO_W, CANVAS_H, NAVY, fromLeft, 'left');
  } else {
    block(doc, PHOTO_X, 0, PHOTO_W, CANVAS_H, NAVY);
  }
  block(doc, PHOTO_X + 36, 70, 30, 3, brandAccent(doc));
  paragraph(
    doc,
    'Medimos lo que pasa frente a la pantalla, no lo que suponemos.',
    PHOTO_X + 36,
    112,
    300,
    { size: 20, bold: true, color: WHITE, lineHeight: 26 },
  );
  text(doc, 'AUDIENCIAS REALES.', PHOTO_X + 36, CANVAS_H - 60, {
    size: 10,
    bold: true,
    color: BLUE_LIGHT,
    tracking: 1.8,
  });
  text(doc, 'OPORTUNIDADES REALES.', PHOTO_X + 36, CANVAS_H - 44, {
    size: 10,
    bold: true,
    color: BLUE_LIGHT,
    tracking: 1.8,
  });

  const pageNumber = doc.getNumberOfPages();
  text(doc, 'in-Store Media', M, CANVAS_H - 20, {
    size: 9,
    bold: true,
    color: NAVY,
  });
  text(doc, 'Reporte de audiencia de campaña', M + 76, CANVAS_H - 20, {
    size: 8,
    color: MUTED,
    tracking: 1,
  });
  block(doc, CANVAS_W - M - 24, CANVAS_H - 34, 24, 18, NAVY);
  text(
    doc,
    String(pageNumber).padStart(2, '0'),
    CANVAS_W - M - 12,
    CANVAS_H - 22,
    { size: 10, bold: true, color: WHITE, align: 'center' },
  );
}

function chedrauiCover(
  doc: jsPDF,
  report: QuividiCampaignReport,
  assets: PdfAssets,
) {
  const header = brandHeader(report);
  const summary = brandCampaignSummary(report);
  const x = 490;
  const width = CANVAS_W - M - x;
  logo(doc, assets, M, 32, 39);
  text(doc, 'MUPI DIGITAL EXTERIOR', M, 160, {
    size: 12,
    bold: true,
    color: BLUE,
    tracking: 2,
  });
  text(doc, 'Informe de', M, 227, { size: 53, bold: true });
  text(doc, 'audiencia', M, 281, { size: 53, bold: true });
  paragraph(doc, report.campaignName, M, 332, 392, {
    size: 22,
    bold: true,
    color: NAVY,
    lineHeight: 26,
  });
  text(
    doc,
    `Circuito Chedraui OUT · ${header.totalStores} sucursales`,
    M,
    405,
    { size: 14, color: MUTED },
  );
  text(doc, 'IMPACTOS DE CAMPAÑA', M, 484, {
    size: 11,
    bold: true,
    color: BLUE,
  });
  text(doc, formatCount(summary.estimatedOts), M, 548, {
    size: 57,
    bold: true,
  });
  text(doc, 'IMPACTOS PROMEDIO / DÍA COMPLETO', M, 622, {
    size: 11,
    bold: true,
    color: BLUE,
  });
  text(doc, formatCount(summary.dailyAverage), M, 672, {
    size: 38,
    bold: true,
  });

  if (assets.cover)
    photoCover(doc, assets.cover, 'JPEG', x, 136, width, 336, 0.5, 0.52);
  block(doc, x, 503, width, 1, HAIR);
  text(doc, 'Vigencia de campaña', x, 570, { size: 12, color: MUTED });
  text(
    doc,
    `${formatCivilDate(report.startDate)} — ${formatCivilDate(report.endDate)}`,
    x,
    595,
    { size: 16, bold: true },
  );
  const local = new Intl.DateTimeFormat('es-MX', {
    timeZone: 'America/Mexico_City',
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(report.generatedAt);
  text(doc, `Consulta · ${local} h CDMX`, x, 643, {
    size: 13,
    bold: true,
    color: BLUE,
  });
  const cutoff = report.measuredEndDate
    ? formatCivilDate(report.measuredEndDate)
    : '';
  const partial = report.partialUntil
    ? `, ${report.partialUntil} h (día parcial)`
    : '';
  text(doc, `Datos solicitados hasta el ${cutoff}${partial}`, x, 668, {
    size: 11,
    color: MUTED,
  });
  pageFooter(
    doc,
    doc.getNumberOfPages(),
    'INFORME DE AUDIENCIA',
    'Horario de operación · 06:00–22:00 h CDMX',
  );
}

interface ClosingInsight {
  label: string;
  value: string;
  detail: string;
  advice: string;
}

/**
 * Conclusiones del cierre Chedraui OUT: día, franja, hora y público con más
 * peso en la campaña. Todo sale de las mismas funciones que alimentan las
 * páginas de Evolución, Audiencia y Horarios, así que el cierre nunca
 * contradice al resto del informe. Sin dato suficiente, la tarjeta lo dice.
 */
function chedrauiClosingInsights(
  report: QuividiCampaignReport,
): ClosingInsight[] {
  const missing = 'Sin detalle suficiente en esta vigencia';
  const daily = brandDaily(report);
  const hourly = brandHourlyDistribution(report);
  const pyramid = brandGenderAge(report);

  const weekday = topWeekdayLabel(daily);
  const completeTotal = daily
    .filter((point) => point.partialUntil === undefined)
    .reduce((total, point) => total + point.estimatedOts, 0);
  const window = peakWindow(hourly);
  const peak = topHourLabel(hourly);
  const peakShare = hourly.find((point) => point.hour === peak)?.share;
  const audience = pyramid[0];
  const hh = (hour: number) => `${String(hour).padStart(2, '0')}:00`;

  let audienceValue = '—';
  let audienceDetail = missing;
  if (audience) {
    const female = audience.female >= audience.male;
    const range = /\(([^)]+)\)/.exec(audience.age)?.[1] ?? audience.age;
    audienceValue = `${female ? 'Mujeres' : 'Hombres'} · ${range}`;
    audienceDetail = `${formatPercent(female ? audience.female : audience.male, 0)} de la audiencia observada`;
  }

  return [
    {
      label: 'DÍA CON MÁS TRÁFICO',
      value: weekday?.label ?? '—',
      detail:
        weekday && completeTotal > 0
          ? `${formatPercent((weekday.ots / completeTotal) * 100, 0)} de los impactos de la campaña`
          : missing,
      advice: 'Prioriza ese día para el material con la oferta principal.',
    },
    {
      label: 'FRANJA DE MAYOR TRÁNSITO',
      value: window ? `${hh(window.startHour)} – ${hh(window.endHour)} h` : '—',
      detail: window
        ? `${formatPercent(window.percent, 0)} de los impactos de la campaña`
        : missing,
      advice: 'Referencia para calendarizar activaciones puntuales.',
    },
    {
      label: 'HORA PICO',
      value: peak !== null ? `${hh(peak)} h` : '—',
      detail:
        peakShare !== undefined
          ? `${formatPercent(peakShare, 0)} de los impactos de la campaña`
          : missing,
      advice: 'El momento con más personas frente a la pantalla.',
    },
    {
      label: 'PÚBLICO PREDOMINANTE',
      value: audienceValue,
      detail: audienceDetail,
      advice: 'Buena referencia para el tono creativo de la próxima campaña.',
    },
  ];
}

/** Tamaño de letra más grande (≤ `max`) con el que `value` cabe en `width`. */
function fittedSize(
  doc: jsPDF,
  value: string,
  width: number,
  max: number,
): number {
  let size = max;
  while (size > 14 && textWidth(doc, value, size, true) > width) size -= 1;
  return size;
}

function chedrauiClosing(
  doc: jsPDF,
  report: QuividiCampaignReport,
  assets: PdfAssets,
) {
  pageHeader(doc, assets, report);
  const accent = brandAccent(doc);
  const LEFT_W = 610;

  eyebrow(doc, '05 · CIERRE', 88);
  text(doc, 'Conclusiones de la campaña', M, 124, {
    size: 26,
    bold: true,
    color: NAVY,
  });
  text(doc, 'Mupi digital exterior · Circuito Chedraui OUT', M, 150, {
    size: 13,
    color: MUTED,
  });

  const GAP = 20;
  const CARD_W = (LEFT_W - GAP) / 2;
  const CARD_H = 196;
  const PAD = 20;
  chedrauiClosingInsights(report).forEach((insight, index) => {
    const x = M + (index % 2) * (CARD_W + GAP);
    const y = 180 + Math.floor(index / 2) * (CARD_H + GAP);
    stroke(doc, HAIR);
    doc.setLineWidth(u(1));
    doc.rect(u(x), u(y), u(CARD_W), u(CARD_H), 'S');
    block(doc, x, y, 4, CARD_H, accent);
    text(doc, insight.label, x + PAD, y + 32, {
      size: 9.5,
      bold: true,
      color: accent,
      tracking: 1,
    });
    const width = CARD_W - PAD * 2;
    text(doc, insight.value, x + PAD, y + 74, {
      size: fittedSize(doc, insight.value, width, 28),
      bold: true,
      color: NAVY,
    });
    paragraph(doc, insight.detail, x + PAD, y + 100, width, {
      size: 11,
      color: MUTED,
      lineHeight: 15,
    });
    paragraph(doc, insight.advice, x + PAD, y + 140, width, {
      size: 11.5,
      color: NAVY,
      lineHeight: 16,
    });
  });
  doc.setLineWidth(u(0.75));

  // Franja inferior: ficha del circuito, sin repetir la cifra de portada.
  const topStore = brandTopStores(report).stores[0]?.storeName;
  const facts: Array<[string, string]> = [
    [String(brandHeader(report).totalStores), 'sucursales en el circuito'],
    ['06:00 – 22:00 h', 'horario de operación CDMX'],
  ];
  if (topStore) facts.push([topStore, 'sucursal con más impactos']);
  block(doc, M, 628, LEFT_W, 1, HAIR);
  const FACT_W = LEFT_W / 3;
  facts.forEach(([value, label], index) => {
    const x = M + index * FACT_W;
    text(doc, value, x, 662, {
      size: fittedSize(doc, value, FACT_W - 12, 20),
      bold: true,
      color: NAVY,
    });
    text(doc, label, x, 682, { size: 10.5, color: MUTED });
  });

  if (assets.chedrauiClosing)
    photoCover(doc, assets.chedrauiClosing, 'JPEG', 718, 104, 271, 581);
  pageFooter(
    doc,
    doc.getNumberOfPages(),
    'CIRCUITO CHEDRAUI OUT',
    `${formatPercent(brandCoverage(report).measuredPercent, 0)} de tiendas con flujo vinculado`,
  );
}

/** Genera el informe de audiencia de marca y lo devuelve como Blob. */
export async function renderQuividiCampaignPdf(
  report: QuividiCampaignReport,
  assets: PdfAssets,
): Promise<jsPDF> {
  const { jsPDF: JsPdf } = await import('jspdf');
  const doc = new JsPdf({
    unit: 'mm',
    format: 'a4',
    orientation: 'landscape',
    compress: Boolean(assets.fonts),
  });
  if (assets.fonts) {
    for (const style of ['normal', 'bold'] as const) {
      const name = `Roboto-${style}.ttf`;
      doc.addFileToVFS(name, assets.fonts[style]);
      doc.addFont(name, 'Roboto', style);
    }
  }
  doc.setLineWidth(u(0.75));

  // El PDF comercial acota OTS a la franja operativa de cara a la
  // marca (10:00–22:00): brandOperationalReport reconstruye supportDays desde
  // supportHours dentro de esa franja. supportHours y demographics (sin hora)
  // pasan igual; el Excel técnico sigue usando `report` sin acotar. Después
  // se rellenan los huecos con el promedio propio de cada pantalla
  // (`quividiGapFill.ts`): lo estimado se publica igual que lo medido y sólo
  // se documenta en la hoja «Auditoría de cifras» del Excel.
  const operational = brandGapFilledReport(brandOperationalReport(report));

  if (report.retailerLabel) chedrauiCover(doc, operational, assets);
  else coverPage(doc, operational, assets);
  doc.addPage();
  evolutionPage(doc, operational, assets);
  doc.addPage();
  audiencePage(doc, operational, assets);
  doc.addPage();
  horariosPage(doc, operational, assets);
  doc.addPage();
  topStoresPage(doc, operational, assets);
  doc.addPage();
  if (report.retailerLabel) chedrauiClosing(doc, operational, assets);
  else closingPage(doc, operational, assets);

  if (doc.getNumberOfPages() < MIN_PAGE_COUNT) {
    throw new Error(
      `El informe comercial debe contener al menos ${MIN_PAGE_COUNT} páginas.`,
    );
  }
  return doc;
}

export async function buildQuividiCampaignPdfBlob(
  report: QuividiCampaignReport,
): Promise<Blob> {
  const doc = await renderQuividiCampaignPdf(report, await loadAssets());
  return doc.output('blob');
}

/** Nombre de archivo comercial, sin referencias a la plataforma de medición. */
export function quividiCampaignPdfFileName(
  report: QuividiCampaignReport,
): string {
  const safe = report.campaignName.replace(/[\\/:*?"<>|]/g, '_').trim();
  return `Audiencia_${safe || 'campana'}_${report.startDate}_${report.endDate}.pdf`;
}
