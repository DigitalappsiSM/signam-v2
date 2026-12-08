import { useState } from 'react';
import {
  buildGrassfishPlayer,
  type GrassfishPlayer,
  type GrassfishPlayerFields,
} from '@/domain/grassfish';

const fields: Array<
  [keyof Omit<GrassfishPlayerFields, 'mode'>, string, boolean]
> = [
  ['boxId', 'Box-ID', true],
  ['name', 'Nombre del player', true],
  ['cadena', 'Cadena', true],
  ['storeKey', 'Clave de tienda', false],
  ['loc1', 'Location ID · Cámara 1', false],
  ['loc2', 'Location ID · Cámara 2', false],
];

export function GrassfishPlayerForm({
  player,
  busy,
  onSave,
  onClose,
}: {
  player?: GrassfishPlayer;
  busy: boolean;
  onSave: (player: GrassfishPlayer) => Promise<void>;
  onClose: () => void;
}) {
  const [values, setValues] = useState<GrassfishPlayerFields>({
    boxId: player?.boxId ?? '',
    name: player?.name ?? '',
    cadena: player?.cadena ?? 'Chedraui',
    storeKey: player?.storeKey ?? '',
    loc1: player?.camera1?.locationId.toString() ?? '',
    loc2: player?.camera2?.locationId.toString() ?? '',
    mode: player?.audienceMode ?? 'primary',
  });
  const [error, setError] = useState('');
  const title = player ? 'Editar player' : 'Agregar player';

  async function submit() {
    setError('');
    try {
      const next = buildGrassfishPlayer({
        boxId: values.boxId.trim().toUpperCase(),
        name: values.name.trim(),
        cadena: values.cadena.trim(),
        storeKey: values.storeKey.trim(),
        loc1: values.loc1.trim(),
        loc2: values.loc2.trim(),
        mode: values.mode,
      });
      if (!next.cadena) throw new Error('Captura la cadena.');
      await onSave(next);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'No se pudo guardar el player.',
      );
    }
  }

  return (
    <div className="modal" role="dialog" aria-modal="true" aria-label={title}>
      <div
        className="modal__backdrop"
        aria-hidden="true"
        onClick={busy ? undefined : onClose}
      />
      <form
        className="modal__card"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <h2 className="modal__title">{title}</h2>
        <div className="screen-form__grid">
          {fields.map(([key, label, required]) => (
            <label className="screen-form__field" key={key}>
              <span>{label}</span>
              <input
                required={required}
                readOnly={key === 'boxId' && !!player}
                disabled={busy}
                value={values[key]}
                onChange={(event) =>
                  setValues({ ...values, [key]: event.target.value })
                }
              />
            </label>
          ))}
          <label className="screen-form__field">
            <span>Total de audiencia</span>
            <select
              disabled={busy}
              value={values.mode}
              onChange={(event) =>
                setValues({ ...values, mode: event.target.value })
              }
            >
              <option value="primary">Cámara 1</option>
              <option value="both">Ambas cámaras</option>
            </select>
          </label>
        </div>
        {error && (
          <p role="alert" className="catalog__error">
            {error}
          </p>
        )}
        <div className="modal__actions">
          <button
            className="btn btn-secondary"
            type="button"
            disabled={busy}
            onClick={onClose}
          >
            Cancelar
          </button>
          <button className="btn btn-primary" type="submit" disabled={busy}>
            {busy ? 'Guardando…' : 'Guardar'}
          </button>
        </div>
      </form>
    </div>
  );
}
