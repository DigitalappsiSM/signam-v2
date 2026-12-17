import { Workbook } from 'exceljs';
import type { QuividiCampaignReport } from '../src/domain/quividi';
import {
  brandCampaignSummary,
  brandFormatAverageAssignments,
  brandOperationalReport,
  brandPartialSupportDays,
  brandSupportDays,
} from '../src/modules/exports/quividiBrandReport';
import {
  brandGapFill,
  gapFillMethodLabel,
} from '../src/modules/exports/quividiGapFill';

export async function renderAudit(
  input: QuividiCampaignReport,
): Promise<ArrayBuffer> {
  const measured = brandOperationalReport(input);
  const { report, fills } = brandGapFill(measured);
  const summary = brandCampaignSummary(report);
  const days = [
    ...brandSupportDays(measured),
    ...brandPartialSupportDays(measured),
  ].filter((row) => row.status !== 'missing');
  const workbook = new Workbook();
  const readings = workbook.addWorksheet('Medición real', {
    views: [{ state: 'frozen', ySplit: 6 }],
  });
  const audit = workbook.addWorksheet('Ajustes y conciliación');

  for (const sheet of [readings, audit]) {
    sheet.addRow([input.campaignName]);
    sheet.addRow(['Vigencia', input.startDate, input.endDate]);
    sheet.addRow([
      'Corte de medición',
      input.measuredEndDate,
      input.partialUntil ?? 'Día completo',
    ]);
    sheet.addRow(['Horario (CDMX)', '06:00–22:00']);
    sheet.addRow([]);
    sheet.getRow(1).font = { bold: true, size: 14 };
  }

  readings.addRow([
    'Fecha',
    'Box ID',
    'Sucursal',
    'Soporte',
    'Cámaras con lectura',
    'OTS medidos',
    'OTS efectivos',
    'Espectadores',
  ]);
  for (const row of days) {
    readings.addRow([
      row.date,
      row.storeNumber,
      row.storeName,
      row.support,
      row.measuredCameras,
      row.ots,
      row.effectiveOts,
      row.watchers,
    ]);
  }
  readings.autoFilter = { from: 'A6', to: `H${readings.rowCount}` };

  const rawOts = days.reduce((total, row) => total + row.ots, 0);
  const duplicateOts = days.reduce(
    (total, row) => total + row.publishedOts - row.ots,
    0,
  );
  const line = (name: string, value: number) => {
    const row = audit.addRow([name, value]);
    row.getCell(2).numFmt = '#,##0.00';
  };
  line('OTS medidos', rawOts);
  line('OTS añadidos por duplicación', duplicateOts);
  line('OTS añadidos por relleno propio', summary.filledOts);
  line('OTS añadidos por promedio del formato', summary.extrapolatedOts);
  line('Total del PDF antes de redondear', summary.estimatedOts);
  line('Total mostrado en la portada', Math.round(summary.estimatedOts));

  const header = (labels: string[]) => {
    audit.addRow([]);
    audit.addRow(labels).font = { bold: true };
  };
  header([
    'Fecha',
    'Box ID',
    'Sucursal',
    'Soporte',
    'Factor',
    'OTS medidos',
    'OTS añadidos por duplicación',
  ]);
  for (const row of days) {
    const addition = row.publishedOts - row.ots;
    if (addition !== 0) {
      audit.addRow([
        row.date,
        row.storeNumber,
        row.storeName,
        row.support,
        row.publishedFactor ?? 2,
        row.ots,
        addition,
      ]);
    }
  }
  header([
    'Fecha',
    'Box ID',
    'Sucursal',
    'Soporte',
    'Método de relleno',
    'Días de referencia',
    'Horas rellenadas',
    'OTS añadidos',
  ]);
  for (const fill of fills) {
    audit.addRow([
      fill.date,
      fill.storeNumber,
      fill.storeName,
      fill.support,
      gapFillMethodLabel(fill),
      fill.basisDays,
      fill.missingHours,
      fill.publishedOts,
    ]);
  }
  header([
    'Box ID',
    'Sucursal',
    'Soporte',
    'Días al promedio',
    'OTS por día',
    'OTS añadidos por promedio del formato',
  ]);
  for (const row of brandFormatAverageAssignments(report, input)) {
    audit.addRow([
      row.storeNumber,
      row.storeName,
      row.support,
      row.days,
      row.rate,
      row.ots,
    ]);
  }
  for (const sheet of [readings, audit]) {
    sheet.getRow(6).font = { bold: true };
    const widths =
      sheet === readings
        ? [16, 16, 34, 20, 24, 18, 18, 18]
        : [39, 22, 34, 23, 40, 42, 32, 20];
    widths.forEach((width, index) => {
      sheet.getColumn(index + 1).width = width;
    });
  }
  return workbook.xlsx.writeBuffer();
}
