import { createHash } from 'node:crypto';

export function nameKey(name: string): string {
  return name
    .normalize('NFC')
    .trim()
    .replace(/\s+/g, ' ')
    .toLocaleUpperCase('es-MX');
}

export function digest(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

export interface Placement {
  id: string;
  retailerCode: string;
  campaignNumber: string;
  lineNumber: string;
  commercial?: string;
  sourceFields?: Record<string, unknown>;
}

export function seller(row: Placement): string {
  return String(row.commercial || row.sourceFields?.Comercial || '').trim();
}

export interface DigitalItem {
  id: string;
  retailerCode: string;
  retailerLabel: string;
  supportCode: string;
  supportLabel: string;
  campaignNumber: string;
  client: string;
  advertiser: string;
  product: string;
  creativityId: string;
  periodLabel: string;
  periodStart: string;
  periodEnd: string;
  placementRowIds: string[];
}

export interface Tracking {
  lifecycleStatus?: string;
  checks?: Record<string, { completed?: boolean }>;
}

const campaignOf = (row: { retailerCode: string; campaignNumber: string }) =>
  JSON.stringify([row.retailerCode, row.campaignNumber]);

export function ownership(rows: Placement[]) {
  const owners = new Map<string, Set<string>>();
  for (const row of rows) {
    const campaign = campaignOf(row);
    const names = owners.get(campaign) ?? new Set<string>();
    names.add(nameKey(seller(row)));
    owners.set(campaign, names);
  }
  return owners;
}

export function ownedPlacements(rows: Placement[], name: string) {
  const key = nameKey(name);
  const owners = ownership(rows);
  return rows.filter(
    (row) =>
      key &&
      owners.get(campaignOf(row))?.size === 1 &&
      nameKey(seller(row)) === key,
  );
}

export function groupCampaigns(
  owned: Placement[],
  items: DigitalItem[],
  tracking: Map<string, Tracking>,
  includeCommercial = false,
) {
  const source = new Map(owned.map((row) => [row.id, row]));
  interface Line {
    lineNumber: string;
    cancelled: boolean;
    checks: { link: boolean; validation: boolean; cms: boolean };
  }
  interface Card {
    id: string;
    number: string;
    client: string;
    advertiser: string;
    product: string;
    retailer: string;
    support: string;
    creativityId: string;
    period: string;
    lines: Line[];
    commercials?: string[];
  }
  const groups = new Map<string, Card>();
  for (const item of items) {
    if (
      !item.placementRowIds?.length ||
      !item.placementRowIds.every(
        (id) =>
          source.has(id) && campaignOf(source.get(id)!) === campaignOf(item),
      )
    )
      continue;
    const key = digest(
      JSON.stringify([
        item.retailerCode,
        item.supportCode,
        item.campaignNumber,
        nameKey(item.client),
        item.periodStart,
        item.periodEnd,
        item.creativityId || null,
        item.creativityId ? null : item.id,
      ]),
    );
    const card = groups.get(key) ?? {
      id: key,
      number: item.campaignNumber,
      client: item.client,
      advertiser: item.advertiser,
      product: item.product,
      retailer: item.retailerLabel,
      support: item.supportLabel,
      creativityId: item.creativityId,
      period: item.periodLabel,
      lines: [],
    };
    if (includeCommercial) {
      const names = item.placementRowIds.map((id) => seller(source.get(id)!));
      card.commercials = [...new Set([...(card.commercials ?? []), ...names])];
    }
    const state = tracking.get(item.id);
    for (const id of item.placementRowIds) {
      card.lines.push({
        lineNumber: source.get(id)!.lineNumber,
        cancelled: state?.lifecycleStatus === 'cancelled',
        checks: {
          link: state?.checks?.downloadLink?.completed === true,
          validation: state?.checks?.retailerValidation?.completed === true,
          cms: state?.checks?.cmsProgramming?.completed === true,
        },
      });
    }
    groups.set(key, card);
  }
  return [...groups.values()].sort(
    (a, b) =>
      a.number.localeCompare(b.number, 'es', { numeric: true }) ||
      a.period.localeCompare(b.period),
  );
}
