import { requireCurrentWorkspaceAccount } from '../workspaceAccess';
import { defineSecret } from 'firebase-functions/params';
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { text, validMonth } from './analysis';
import { readOdooOverview } from './readOverview';

const ODOO_API_KEY = defineSecret('ODOO_API_KEY');

export const overview = onCall(
  { secrets: [ODOO_API_KEY], timeoutSeconds: 300, memory: '512MiB' },
  async (request) => {
    await requireCurrentWorkspaceAccount(request);
    if (!request.auth)
      throw new HttpsError('unauthenticated', 'Debes iniciar sesión.');
    if (
      !['admin', 'operator', 'viewer'].includes(text(request.auth.token.role))
    )
      throw new HttpsError(
        'permission-denied',
        'Tu rol no permite consultar incidencias Odoo.',
      );
    const month: unknown = request.data?.month;
    if (!validMonth(month))
      throw new HttpsError('invalid-argument', 'Selecciona un mes válido.');
    const key = ODOO_API_KEY.value();
    if (!key)
      throw new HttpsError(
        'failed-precondition',
        'La conexión Odoo no está configurada.',
      );
    return readOdooOverview(key, month);
  },
);
