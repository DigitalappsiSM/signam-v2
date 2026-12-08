import { describe, expect, it } from 'vitest';
import {
  ownedPlacements,
  groupCampaigns,
  type Placement,
  type DigitalItem,
} from './campaigns';

const row = (
  id: string,
  campaignNumber: string,
  commercial: string,
): Placement => ({
  id,
  retailerCode: 'CHEDRAUI',
  campaignNumber,
  commercial,
  lineNumber: id,
});
const rows = [
  row('20', '26801', 'Ana'),
  { ...row('50', '26801', ''), sourceFields: { Comercial: ' ANA ' } },
  row('60', '2', 'Bea'),
  row('70', '3', 'Ana'),
  row('80', '3', 'Bea'),
  row('90', '4', ''),
];
const item = (placement: Placement): DigitalItem => ({
  id: placement.id,
  campaignNumber: placement.campaignNumber,
  client: 'Mastercard',
  advertiser: 'MC',
  product: 'Tarjeta',
  retailerCode: 'CHEDRAUI',
  retailerLabel: 'Chedraui',
  supportCode: 'MUPI',
  supportLabel: 'Mupi digital',
  periodLabel: 'C26',
  periodStart: '2026-12-15',
  periodEnd: '2026-12-28',
  creativityId: '66844',
  placementRowIds: [placement.id],
});
describe('Mis campañas', () => {
  it('aísla dos titulares incluso con comercial histórico y excluye campañas ambiguas', () => {
    expect(ownedPlacements(rows, 'Ana').map((r) => r.id)).toEqual(['20', '50']);
    expect(ownedPlacements(rows, 'Bea').map((r) => r.id)).toEqual(['60']);
    expect(ownedPlacements(rows, '')).toEqual([]);
  });
  it('agrupa dos formatos con sus checks y conserva el pendiente de creatividad', () => {
    const selected = ownedPlacements(rows, 'Ana');
    const items = rows.map(item);
    const cards = groupCampaigns(
      selected,
      [...items, { ...items[0]!, id: 'pending', creativityId: '' }],
      new Map([['20', { checks: { cmsProgramming: { completed: true } } }]]),
    );
    expect(cards).toHaveLength(2);
    expect(
      cards.find((c) => c.creativityId)?.lines.map((l) => l.checks.cms),
    ).toEqual([true, false]);
    expect(cards.every((c) => c.number === '26801')).toBe(true);
    expect(
      groupCampaigns(ownedPlacements(rows, 'Bea'), items, new Map()).map(
        (c) => c.id,
      ),
    ).not.toContain(cards[0]!.id);
  });
});
