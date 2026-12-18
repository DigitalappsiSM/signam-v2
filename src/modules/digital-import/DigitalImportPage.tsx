import { useState } from 'react';
import { useAuth } from '@/app/providers/AuthProvider';
import { can } from '@/app/permissions';
import { PageHeader } from '@/components/PageHeader';
import { LoadingOverlay } from '@/components/LoadingOverlay';
import {
  acceptedRows,
  detectConflicts,
  initialDigitalProfiles,
  parseDigitalWorkbook,
  resolutionHash,
  resolveConflict,
  type DigitalConflictGroup,
  type DigitalImportResolution,
  type DigitalParseResult,
} from '@/domain/digital-operations';
import { listDigitalProfiles } from '@/services/digitalCatalog';
import { completeDigitalImport } from '@/services/digitalImportBatches';
import './digital.css';
export function DigitalImportPage() {
  const { user } = useAuth();
  const [file, setFile] = useState<File | null>(null),
    [result, setResult] = useState<DigitalParseResult | null>(null),
    [profiles, setProfiles] = useState(
      initialDigitalProfiles({ uid: 'preview', email: 'preview' }),
    ),
    [groups, setGroups] = useState<DigitalConflictGroup[]>([]),
    [periods, setPeriods] = useState<string[]>([]),
    [completeSnapshot, setCompleteSnapshot] = useState(false),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState('');
  const actor = { uid: user?.uid ?? '', email: user?.email ?? '' };
  const allowed = !!user && can(user.role, 'digitalOperations.import');
  async function analyze(selected: File) {
    setBusy(true);
    setMessage('');
    setCompleteSnapshot(false);
    try {
      const stored = await listDigitalProfiles();
      const active = stored.length ? stored : profiles;
      setProfiles(active);
      const parsed = parseDigitalWorkbook(await selected.arrayBuffer(), active);
      setResult(parsed);
      setGroups(detectConflicts(parsed.rows));
      setPeriods(parsed.periods.map((p) => p.periodId));
    } catch (e) {
      setMessage(e instanceof Error ? e.message : String(e));
      setResult(null);
    } finally {
      setBusy(false);
    }
  }
  function confirm(
    group: DigitalConflictGroup,
    selectedIndex = group.rowIndexes[0],
  ) {
    if (!result) return;
    if (selectedIndex === undefined) return;
    const accepted = [selectedIndex];
    const resolution = resolveConflict(
      group,
      group.kind === 'exact-duplicate' ? 'keep-one' : 'choose-primary',
      accepted,
      result.rows,
      'preview',
      actor,
    );
    setGroups((all) => all.map((g) => (g.id === group.id ? resolution : g)));
  }
  async function save() {
    if (!file || !result) return;
    setBusy(true);
    try {
      const accepted = acceptedRows(result.rows, groups),
        resolutions = groups as DigitalImportResolution[];
      const response = await completeDigitalImport({
        file,
        contentHash: result.contentHash,
        resolutionHash: resolutionHash(groups),
        rows: accepted,
        profiles,
        periods: result.periods,
        confirmedPeriodIds: periods,
        completeSnapshot,
        resolutions,
        sourceRows: result.sourceRows,
        ignored: result.ignored.length,
        rejected: result.issues.length,
        actor,
      });
      setMessage(
        response.idempotent
          ? `Archivo ya importado en el lote ${response.batch.id}.`
          : `Importación completada: ${response.batch.id}.`,
      );
    } catch (e) {
      setMessage(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }
  const blocked =
    !result ||
    result.issues.some((i) => i.blocking) ||
    !periods.length ||
    !result.rows.some((row) => periods.includes(row.periodId)) ||
    groups.some((g) => !g.confirmed);
  return (
    <section>
      <PageHeader
        title="Importación Digital"
        description="Seguimiento Campañas de Ekon para Copete Digital y Mupi Digital de Chedraui."
      />
      <div className="digital-card">
        <ol className="digital-steps">
          <li>Archivo y esquema</li>
          <li>Catálogo</li>
          <li>Catorcenas</li>
          <li>Duplicados</li>
          <li>Diff y confirmación</li>
        </ol>
        <label className="digital-field">
          Archivo .xlsx
          <input
            type="file"
            accept=".xlsx"
            disabled={!allowed || busy}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) {
                setFile(f);
                void analyze(f);
              }
            }}
          />
        </label>
        {busy && (
          <LoadingOverlay
            variant="import"
            title="Procesando archivo…"
            description="Detectando catorcenas, duplicados y conflictos."
          />
        )}
        {message && <p role="status">{message}</p>}
      </div>
      {result && (
        <>
          <div className="digital-grid">
            <article className="digital-card">
              <strong>{result.sourceRows}</strong>
              <span>filas origen</span>
            </article>
            <article className="digital-card">
              <strong>{result.rows.length}</strong>
              <span>dentro del catálogo</span>
            </article>
            <article className="digital-card">
              <strong>{result.ignored.length}</strong>
              <span>ignoradas por catálogo</span>
            </article>
            <article className="digital-card">
              <strong>{result.issues.length}</strong>
              <span>incidencias</span>
            </article>
          </div>
          <div className="digital-card">
            <h2>Confirmar catorcenas</h2>
            {result.periods.map((p) => (
              <label key={p.periodId}>
                <input
                  type="checkbox"
                  checked={periods.includes(p.periodId)}
                  onChange={(e) =>
                    setPeriods((v) =>
                      e.target.checked
                        ? [...v, p.periodId]
                        : v.filter((x) => x !== p.periodId),
                    )
                  }
                />
                {p.periodId}: {p.startDate} a {p.endDate}
              </label>
            ))}
          </div>
          <div className="digital-card">
            <h2>Duplicados y conflictos</h2>
            {groups.length === 0 ? (
              <p>Sin grupos duplicados.</p>
            ) : (
              groups.map((g) => (
                <div className="digital-conflict" key={g.id}>
                  <strong>
                    {g.kind === 'exact-duplicate'
                      ? 'Duplicado exacto'
                      : 'Conflicto lógico'}
                  </strong>{' '}
                  · filas{' '}
                  {g.rowIndexes
                    .map((i) => result.rows[i]?.sourceRow)
                    .filter((value) => value !== undefined)
                    .join(', ')}
                  {g.differentFields.length > 0 && (
                    <p>Diferencias: {g.differentFields.join(', ')}</p>
                  )}
                  {g.confirmed ? (
                    <span>Resolución confirmada</span>
                  ) : g.kind === 'exact-duplicate' ? (
                    <button type="button" onClick={() => confirm(g)}>
                      Conservar una copia
                    </button>
                  ) : (
                    g.rowIndexes.map((index) => (
                      <button
                        key={index}
                        type="button"
                        onClick={() => confirm(g, index)}
                      >
                        Conservar fila {result.rows[index]?.sourceRow}
                        {' · '}
                        {result.rows[index]?.creativityId ||
                          'Pendiente de creatividad'}
                      </button>
                    ))
                  )}
                </div>
              ))
            )}
          </div>
          {!!result.warnings.length && (
            <div className="digital-card">
              <h2>Avisos</h2>
              <ul>
                {result.warnings.map((warning, index) => (
                  <li key={index}>{warning}</li>
                ))}
              </ul>
            </div>
          )}
          {!!result.issues.length && (
            <div className="digital-card">
              <h2>Incidencias</h2>
              <ul>
                {result.issues.map((issue, index) => (
                  <li key={index}>
                    Fila {issue.sourceRow} · {issue.message}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <label className="digital-field">
            <input
              type="checkbox"
              checked={completeSnapshot}
              onChange={(event) => setCompleteSnapshot(event.target.checked)}
            />
            El archivo contiene todas las líneas de cada combinación de cadena,
            formato y catorcena seleccionada que aparece en el archivo. Las
            líneas ausentes en esas combinaciones se marcarán como no incluidas.
          </label>
          <button
            className="button-primary"
            disabled={blocked || busy || !allowed}
            onClick={() => void save()}
          >
            Confirmar importación aislada
          </button>
          {blocked && (
            <p>
              No se puede importar hasta confirmar periodos, corregir
              incidencias y resolver todos los grupos.
            </p>
          )}
        </>
      )}
    </section>
  );
}
