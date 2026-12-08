import { getAuth } from 'firebase-admin/auth';
import { HttpsError, type CallableRequest } from 'firebase-functions/v2/https';

/** An already issued ID token can outlive a change from a workspace role to KAM. */
export async function requireCurrentWorkspaceAccount(request: CallableRequest) {
  const auth = request.auth;
  if (!auth) throw new HttpsError('unauthenticated', 'Debes iniciar sesión.');
  if (
    !['admin', 'operator', 'viewer', 'commercial'].includes(
      auth.token.role as string,
    )
  )
    throw new HttpsError('permission-denied', 'Tu cuenta no tiene acceso.');
  const account = await getAuth().getUser(auth.uid);
  if (account.disabled || account.customClaims?.role !== auth.token.role)
    throw new HttpsError(
      'permission-denied',
      'Actualiza tu sesión para continuar.',
    );
}
