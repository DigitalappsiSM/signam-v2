import { httpsCallable } from 'firebase/functions';
import { getFirebase } from './firebase';

export interface KamCampaign {
  id: string;
  number: string;
  client: string;
  advertiser: string;
  product: string;
  retailer: string;
  support: string;
  creativityId: string;
  period: string;
  periodStart: string;
  periodEnd: string;
  commercials?: string[];
  lines?: {
    lineNumber: string;
    cancelled: boolean;
    checks: { link: boolean; validation: boolean; cms: boolean };
  }[];
}
export interface KamAdministration {
  names: string[];
  bindings: { uid: string; name: string; email: string }[];
  pendingCampaigns: { retailer: string; campaign: string; reason: string }[];
}
async function call<T>(
  name: string,
  data: object,
  timeout?: number,
): Promise<T> {
  const fb = getFirebase();
  if (!fb) throw new Error('Firebase no está configurado.');
  return (await httpsCallable<object, T>(fb.functions, name, { timeout })(data))
    .data;
}
export const getKamCampaigns = (id?: string) =>
  call<{ campaigns: KamCampaign[] }>('kam-campaigns', id ? { id } : {});
export const getKamAdministration = () =>
  call<KamAdministration>('kam-administration', {});
export const setKamBinding = (uid: string, email: string, name: string) =>
  call('kam-bind', { uid, email, name });

export async function downloadKamAudiencePdf(id: string): Promise<Blob> {
  const { pdf } = await call<{ pdf: string }>(
    'kam-downloadPdf',
    { id },
    550_000,
  );
  const bytes = Uint8Array.from(atob(pdf), (character) =>
    character.charCodeAt(0),
  );
  return new Blob([bytes], { type: 'application/pdf' });
}

export async function downloadKamAudienceAudit(id: string): Promise<Blob> {
  const { xlsx } = await call<{ xlsx: string }>(
    'kam-downloadAudit',
    { id },
    550_000,
  );
  const bytes = Uint8Array.from(atob(xlsx), (character) =>
    character.charCodeAt(0),
  );
  return new Blob([bytes], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}
