import { useEffect, useState } from 'react';
import { sendEmailVerification } from 'firebase/auth';
import { getFirebase } from '@/services/firebase';
import { useAuth } from '@/app/providers/AuthProvider';
import { Link, useParams } from 'react-router-dom';
import { PageHeader } from '@/components/PageHeader';
import { getKamCampaigns, type KamCampaign } from '@/services/kam';

export function KamCampaignsPage() {
  const { campaignKey } = useParams();
  const { user } = useAuth();
  const [status, setStatus] = useState('');
  if (user?.emailVerified === false) {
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
  return <CampaignResults key={campaignKey ?? 'list'} id={campaignKey} />;
}

function CampaignResults({ id }: { id?: string }) {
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
  return (
    <section>
      <PageHeader
        title="Mis campañas"
        description="Campañas digitales asignadas en Ekon."
      />
      {id && (
        <p>
          <Link to="/mis-campanas">Volver a mis campañas</Link>
        </p>
      )}
      {error ? (
        <p role="alert">{error}</p>
      ) : !campaigns ? (
        <p role="status">Cargando campañas…</p>
      ) : campaigns.length === 0 ? (
        <p>Aún no hay campañas asignadas a tu cuenta.</p>
      ) : (
        campaigns.map((card) => (
          <article className="card" key={card.id}>
            <h2>
              {card.advertiser || card.client} · {card.number}
            </h2>
            <p>
              Cliente · {card.client || 'Sin dato'}
              <br />
              Producto · {card.product || 'Sin dato'}
            </p>
            <p>
              {card.retailer} · {card.support} · {card.period}
            </p>
            <p>
              {card.creativityId
                ? 'Creatividad ' + card.creativityId
                : 'Pendiente de creatividad'}
            </p>
            {id ? (
              <table>
                <thead>
                  <tr>
                    {['Línea Ekon', 'Estado', 'Link', 'Validación', 'CMS'].map(
                      (label) => (
                        <th key={label}>{label}</th>
                      ),
                    )}
                  </tr>
                </thead>
                <tbody>
                  {card.lines.map((line) => (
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
                    card.lines.filter(
                      (line) => line.checks.cms && !line.cancelled,
                    ).length
                  }{' '}
                  de {card.lines.filter((line) => !line.cancelled).length}{' '}
                  líneas activas
                </p>
                <Link to={'/mis-campanas/' + card.id}>Ver seguimiento</Link>
              </>
            )}
          </article>
        ))
      )}
    </section>
  );
}
