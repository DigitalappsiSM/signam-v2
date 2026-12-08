import { useEffect, useState } from 'react';
import type { ManagedUser } from '@/services/users';
import {
  getKamAdministration,
  setKamBinding,
  type KamAdministration,
} from '@/services/kam';

export function KamBindings({ users }: { users: ManagedUser[] }) {
  const [data, setData] = useState<KamAdministration | null>(null);
  const [uid, setUid] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  useEffect(() => {
    let active = true;
    getKamAdministration()
      .then((value) => {
        if (active) setData(value);
      })
      .catch((err: Error) => {
        if (active) setMessage(err.message);
      });
    return () => {
      active = false;
    };
  }, []);
  const account = users.find(
    (user) => user.uid === uid && user.role === 'kam' && !user.disabled,
  );
  const binding = data?.bindings.find((item) => item.uid === uid);
  async function save(value: string) {
    if (value ? !account : !binding) return;
    setBusy(true);
    try {
      await setKamBinding(uid, account?.email ?? binding?.email ?? '', value);
      setData(await getKamAdministration());
      setName(value);
      setMessage(value ? 'Vínculo guardado.' : 'Vínculo retirado.');
    } catch (err) {
      setMessage(
        err instanceof Error
          ? err.message
          : 'No se pudo actualizar el vínculo.',
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="card">
      <h2>Asignación de KAM en Ekon</h2>
      <label>
        Cuenta KAM{' '}
        <select
          value={uid}
          disabled={busy}
          onChange={(e) => {
            setUid(e.target.value);
            setName(
              data?.bindings.find((b) => b.uid === e.target.value)?.name ?? '',
            );
            setMessage('');
          }}
        >
          <option value="">Selecciona una cuenta</option>
          {users
            .filter((u) => u.role === 'kam' && !u.disabled)
            .map((u) => (
              <option key={u.uid} value={u.uid}>
                {u.email}
              </option>
            ))}
          {data?.bindings
            .filter(
              (b) =>
                !users.some(
                  (u) => u.uid === b.uid && u.role === 'kam' && !u.disabled,
                ),
            )
            .map((b) => (
              <option key={b.uid} value={b.uid}>
                {b.email} (vínculo anterior)
              </option>
            ))}
        </select>
      </label>
      <label>
        Comercial en Ekon{' '}
        <input
          list="kam-names"
          value={name}
          onChange={(e) => setName(e.target.value)}
          disabled={!account || busy}
        />
      </label>
      <datalist id="kam-names">
        {data?.names.map((n) => (
          <option key={n} value={n} />
        ))}
      </datalist>
      <button
        className="btn btn-primary"
        disabled={!data || !account || !name.trim() || busy}
        onClick={() => void save(name.trim())}
      >
        Guardar vínculo
      </button>
      {binding && (
        <button
          className="btn btn-secondary"
          disabled={busy}
          onClick={() => void save('')}
        >
          Retirar vínculo
        </button>
      )}
      {message && <p role="status">{message}</p>}
      {!!data?.pendingCampaigns.length && (
        <details>
          <summary>
            Campañas pendientes de asignación ({data.pendingCampaigns.length})
          </summary>
          <ul>
            {data.pendingCampaigns.map((c) => (
              <li key={c.retailer + '|' + c.campaign}>
                {c.retailer} · {c.campaign} · {c.reason}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
