import {
  DIGITAL_SOURCE_SCHEMA,
  type Actor,
  type DigitalSupportProfile,
} from './models';
import { comparisonText } from './normalize';

export const MUPI_DIGITAL = 'MUPI_DIGITAL';

export function initialDigitalProfiles(
  actor: Actor,
  now = Date.now(),
): DigitalSupportProfile[] {
  return [
    { retailer: 'CHEDRAUI', support: 'COPETE DIGITAL', cmsName: null },
    { retailer: 'LA COMER', support: 'COPETE DIGITAL', cmsName: null },
    { retailer: 'CHEDRAUI', support: 'MUPI DIGITAL', cmsName: 'Grassfish' },
  ].map(({ retailer, support, cmsName }) => ({
    id: `${retailer.toLowerCase().replace(/ /g, '-')}-${support.toLowerCase().replace(/ /g, '-')}`,
    retailerCode: retailer.replace(/ /g, '_'),
    retailerLabel: retailer,
    retailerAliases: [retailer],
    supportCode: support.replace(/ /g, '_'),
    supportLabel: support,
    articleAliases: [support],
    sourceSchema: DIGITAL_SOURCE_SCHEMA,
    periodicity: 'fortnight',
    cmsName,
    trackingTemplate: 'external-cms-basic',
    fixationTypeMap: { FIJACION: 'fixation', REVISION: 'continuous' },
    active: true,
    createdAt: now,
    createdByUid: actor.uid,
    createdByEmail: actor.email,
    updatedAt: now,
    updatedByUid: actor.uid,
    updatedByEmail: actor.email,
  }));
}
export function matchProfile(
  profiles: readonly DigitalSupportProfile[],
  retailer: unknown,
  article: unknown,
): DigitalSupportProfile | null {
  const r = comparisonText(retailer),
    a = comparisonText(article);
  return (
    profiles.find(
      (p) =>
        p.active &&
        p.retailerAliases.some((x) => comparisonText(x) === r) &&
        p.articleAliases.some((x) => comparisonText(x) === a),
    ) ?? null
  );
}
export function placementMode(
  value: unknown,
): 'fixation' | 'continuous' | null {
  const normalized = comparisonText(value);
  if (normalized === 'FIJACION') return 'fixation';
  if (normalized === 'REVISION') return 'continuous';
  return null;
}
