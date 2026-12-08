// Ejecutar después del build de functions. El proceso de despliegue no tiene sesión Firebase.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(
  new URL('./check-odoo-connection.mjs', import.meta.url),
);
function preflight(status) {
  const mock = `globalThis.fetch = async (url) => {
    if (!url.startsWith('https://in-storemedia.odoo.com/json/2/')) throw Error('URL inesperada');
    if (${status} !== 200) return Response.json({}, {status: ${status}});
    if (url.endsWith('/helpdesk.team/search_read')) return Response.json([{id: 1, name: 'Liverpool'}]);
    if (url.endsWith('/helpdesk.ticket/fields_get')) return Response.json(Object.fromEntries('id name team_id partner_id user_id stage_id tag_ids description create_date'.split(' ').map(k => [k, {}])));
    if (url.endsWith('/helpdesk.ticket/search_read')) return Response.json([]);
    throw Error('Lectura inesperada');
  };`;
  return spawnSync(
    process.execPath,
    ['--import', 'data:text/javascript,' + encodeURIComponent(mock), script],
    {
      env: { ...process.env, ODOO_API_KEY: 'prueba-local' },
      encoding: 'utf8',
    },
  );
}
test('el preflight puede leer Odoo sin una cuenta Firebase', () => {
  const result = preflight(200);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Lectura Odoo correcta: .*0 tickets/);
});
test('una credencial rechazada por Odoo sigue bloqueando el despliegue', () => {
  const result = preflight(401);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /odoo-auth/);
});
