import { useEffect, useState } from 'react';
import { sendEmailVerification } from 'firebase/auth';
import { getFirebase } from '@/services/firebase';
import { useAuth } from '@/app/providers/AuthProvider';
import { Link, useParams } from 'react-router-dom';
import { PageHeader } from '@/components/PageHeader';
import { Icon } from '@/components/Icon';
import {
  downloadKamAudiencePdf,
  getKamCampaigns,
  type KamCampaign,
} from '@/services/kam';

export function KamCampaignsPage() {
  const { campaignKey } = useParams();
  const { user } = useAuth();
  const [status, setStatus] = useState('');
  const admin = user?.role === 'admin';
  if (!admin && user?.emailVerified === false) {
    const verify = async () => {
      const account = getFirebase()?.auth.currentUser;
      if (!account || account.uid !== user.uid) return;
      try {
        await sendEmailVerification(account);
        setStatus(
          'Revisa tu correo, abre el enlace y vuelve a iniciar sesión.',
        );
      } catch {
        setStatus('No se pudo enviar el correo. Inténtalo de nuevo.');
      }
    };
    return (
      <section className="card">
        <h2>Verifica tu correo</h2>
        <p>{user.email}</p>
        <button onClick={() => void verify()}>
          Enviar enlace de verificación
        </button>
        <p role="status">{status}</p>
      </section>
    );
  }
  return (
    <CampaignResults
      key={campaignKey ?? 'list'}
      id={campaignKey}
      admin={admin}
    />
  );
}

function CampaignResults({ id, admin }: { id?: string; admin: boolean }) {
  const base = admin ? '/campanas-kam' : '/mis-campanas';
  const [commercial, setCommercial] = useState<string | null>(null);
  const [campaigns, setCampaigns] = useState<KamCampaign[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    getKamCampaigns(id)
      .then((result) => {
        if (active) setCampaigns(result.campaigns);
      })
      .catch((err: Error) => {
        if (active) setError(err.message);
      });
    return () => {
      active = false;
    };
  }, [id]);
  const commercials = [
    ...new Set(campaigns?.flatMap((card) => card.commercials ?? [])),
  ].sort((a, b) => a.localeCompare(b, 'es'));
  const shown = campaigns?.filter(
    (card) => commercial === null || card.commercials?.includes(commercial),
  );
  return (
    <section>
      <PageHeader
        title={admin ? 'Campañas KAM' : 'Mis campañas'}
        description={
          admin
            ? 'Mupi Digital de Chedraui por comercial de Ekon.'
            : 'Informes de audiencia de Mupi Digital Chedraui asignados en Ekon.'
        }
      />
      {id && (
        <p>
          <Link to={base}>
            Volver a {admin ? 'Campañas KAM' : 'Mis campañas'}
          </Link>
        </p>
      )}
      {admin && !id && commercials.length > 0 && (
        <label>
          Comercial en Ekon{' '}
          <select
            value={commercial === null ? 'all' : 'name:' + commercial}
            onChange={(event) =>
              setCommercial(
                event.target.value === 'all'
                  ? null
                  : event.target.value.slice(5),
              )
            }
          >
            <option value="all">Todos los comerciales</option>
            {commercials.map((name) => (
              <option key={name} value={'name:' + name}>
                {name || 'Sin comercial en Ekon'}
              </option>
            ))}
          </select>
        </label>
      )}
      {error ? (
        <p role="alert">{error}</p>
      ) : !shown ? (
        <p role="status">Cargando campañas…</p>
      ) : shown.length === 0 ? (
        <p>
          {admin
            ? 'No hay campañas digitales para mostrar.'
            : 'Aún no hay campañas asignadas a tu cuenta.'}
        </p>
      ) : (
        shown.map((card) => (
          <article className="card" key={card.id}>
            <h2>
              {card.advertiser || card.client} · {card.number}
            </h2>
            {admin && (
              <p>
                Comercial ·{' '}
                {card.commercials
                  ?.map((name) => name || 'Sin comercial en Ekon')
                  .join(', ')}
              </p>
            )}
            {admin && (
              <p>
                Cliente · {card.client || 'Sin dato'}
                <br />
                Producto · {card.product || 'Sin dato'}
              </p>
            )}
            <p>
              {card.retailer} · {card.support} · {card.period}
            </p>
            <AudienceDownload card={card} />
            {admin && (
              <p>
                {card.creativityId
                  ? 'Creatividad ' + card.creativityId
                  : 'Pendiente de creatividad'}
              </p>
            )}
            {admin &&
              (id ? (
                <table>
                  <thead>
                    <tr>
                      {[
                        'Línea Ekon',
                        'Estado',
                        'Link',
                        'Validación',
                        'CMS',
                      ].map((label) => (
                        <th key={label}>{label}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {(card.lines ?? []).map((line) => (
                      <tr key={line.lineNumber}>
                        <td>{line.lineNumber}</td>
                        <td>{line.cancelled ? 'Cancelada' : 'Activa'}</td>
                        {[
                          line.checks.link,
                          line.checks.validation,
                          line.checks.cms,
                        ].map((checked, i) => (
                          <td key={i}>{checked ? 'Completo' : 'Pendiente'}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <>
                  <p>
                    Programación CMS ·{' '}
                    {
                      (card.lines ?? []).filter(
                        (line) => line.checks.cms && !line.cancelled,
                      ).length
                    }{' '}
                    de{' '}
                    {
                      (card.lines ?? []).filter((line) => !line.cancelled)
                        .length
                    }{' '}
                    líneas activas
                  </p>
                  <Link to={base + '/' + card.id}>Ver seguimiento</Link>
                </>
              ))}
          </article>
        ))
      )}
    </section>
  );
}

function AudienceDownload({ card }: { card: KamCampaign }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function download() {
    setBusy(true);
    setError('');
    try {
      const blob = await downloadKamAudiencePdf(card.id);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download =
        `Audiencia_Chedraui_${card.number}_${card.period}.pdf`.replace(
          /[\\/:*?"<>|]/g,
          '-',
        );
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : 'No se pudo descargar el PDF.',
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <button
        type="button"
        className="btn btn-secondary"
        disabled={!card.pdfAvailable || busy}
        onClick={() => void download()}
      >
        <Icon name="download" width={18} height={18} />
        {busy
          ? 'Descargando…'
          : card.pdfAvailable
            ? 'Descargar PDF de audiencia'
            : 'PDF de audiencia pendiente'}
      </button>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
