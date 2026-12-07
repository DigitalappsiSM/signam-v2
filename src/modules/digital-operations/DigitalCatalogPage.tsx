import { useEffect, useState } from 'react';
import { useAuth } from '@/app/providers/AuthProvider';
import { can } from '@/app/permissions';
import { PageHeader } from '@/components/PageHeader';
import { EntityAvatar } from '@/components/EntityAvatar';
import { toInitials } from '@/lib/initials';
import {
  initialDigitalProfiles,
  type DigitalSupportProfile,
} from '@/domain/digital-operations';
import {
  listDigitalProfiles,
  saveDigitalProfile,
  seedDigitalProfiles,
} from '@/services/digitalCatalog';
import '../digital-import/digital.css';
export function DigitalCatalogPage() {
  const { user } = useAuth();
  const [profiles, setProfiles] = useState<DigitalSupportProfile[]>([]);
  const actor = { uid: user?.uid ?? '', email: user?.email ?? '' },
    manage = !!user && can(user.role, 'digitalCatalog.manage');
  const hasMissingProfiles = initialDigitalProfiles(actor).some(
    (profile) =>
      !profiles.some(
        (current) =>
          current.id === profile.id ||
          (current.retailerCode === profile.retailerCode &&
            current.supportCode === profile.supportCode),
      ),
  );
  async function load() {
    setProfiles(await listDigitalProfiles());
  }
  useEffect(() => {
    void load();
  }, []);
  async function seed() {
    await seedDigitalProfiles(actor);
    await load();
  }
  async function toggle(p: DigitalSupportProfile) {
    await saveDigitalProfile({ ...p, active: !p.active }, actor);
    await load();
  }
  return (
    <section>
      <PageHeader
        title="Catálogo de soportes digitales"
        description="Perfiles exactos autorizados para el flujo multirretailer."
      />
      {hasMissingProfiles && (
        <button disabled={!manage} onClick={() => void seed()}>
          Agregar perfiles iniciales faltantes
        </button>
      )}
      <div className="digital-table-wrap">
        <table className="digital-table">
          <thead>
            <tr>
              <th>Retailer</th>
              <th>Artículo / soporte</th>
              <th>Alias retailer</th>
              <th>Alias artículo</th>
              <th>CMS</th>
              <th>Estado</th>
              <th>Última edición</th>
            </tr>
          </thead>
          <tbody>
            {profiles.map((p) => (
              <tr key={p.id}>
                <td>
                  <div className="avatar-cell">
                    <EntityAvatar
                      decorative
                      label={toInitials(p.retailerLabel)}
                      color={
                        p.active ? 'var(--cls-inst)' : 'var(--color-text-muted)'
                      }
                    />
                    <span className="avatar-cell__name">{p.retailerLabel}</span>
                  </div>
                </td>
                <td>{p.supportLabel}</td>
                <td>{p.retailerAliases.join(', ')}</td>
                <td>{p.articleAliases.join(', ')}</td>
                <td>{p.cmsName ?? 'CMS externo'}</td>
                <td>
                  <button disabled={!manage} onClick={() => void toggle(p)}>
                    {p.active ? 'Activo' : 'Inactivo'}
                  </button>
                </td>
                <td>{p.updatedByEmail}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
