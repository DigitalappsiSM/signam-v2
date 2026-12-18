import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { QuividiCampaignReport } from '../src/domain/quividi';
import { renderQuividiCampaignPdf } from '../src/modules/exports/quividiCampaignPdf';

const directory = join(__dirname, '../../assets/kam');
const jpeg = (name: string) =>
  'data:image/jpeg;base64,' + readFileSync(join(directory, name), 'base64');

export async function render(
  report: QuividiCampaignReport,
): Promise<ArrayBuffer> {
  const doc = await renderQuividiCampaignPdf(report, {
    logo:
      'data:image/png;base64,' +
      readFileSync(join(__dirname, 'instore-media-color.png'), 'base64'),
    cover: jpeg('chedraui-cover.jpg'),
    closing: null,
    // Mupi Chedraui con anuncio ficticio (sin marcas reales).
    chedrauiClosing: jpeg('chedraui-mupi.jpg'),
    fonts: {
      normal: readFileSync(join(directory, 'Roboto-Regular.ttf'), 'base64'),
      bold: readFileSync(join(directory, 'Roboto-Bold.ttf'), 'base64'),
    },
  });
  return doc.output('arraybuffer');
}

export { renderAudit } from './kam-audit-workbook';
