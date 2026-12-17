import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { EntityAvatar } from '@/components/EntityAvatar';
import { toInitials } from '@/lib/initials';
import '@/modules/liverpool-import/ImportPage.css';
import '@/modules/admira-catalog/CatalogPage.css';
import {
  FilterBar,
  FilterSearch,
  FilterSelect,
  type FilterChip,
} from '@/components/filters';
import type { KamCampaign } from '@/services/kam';

const civilDate = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'America/Mexico_City',
});
const monthLabel = new Intl.DateTimeFormat('es-MX', {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});
const statuses = ['Activa', 'Próxima', 'Finalizada'];
const searchKey = (value: string) =>
  value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
const periodKey = (card: KamCampaign) =>
  `${card.periodStart}/${card.periodEnd}`;
const statusOf = (card: KamCampaign, today: string) =>
  card.periodStart > today
    ? 'Próxima'
    : card.periodEnd < today
      ? 'Finalizada'
      : 'Activa';
const commercialLabel = (name: string) => name || 'Sin comercial en Ekon';

function campaignRows(campaigns: KamCampaign[]) {
  const groups = new Map<string, KamCampaign[]>();
  for (const card of campaigns) {
    const key = JSON.stringify([
      card.number,
      card.client.normalize('NFC').trim().replace(/\s+/g, ' ').toUpperCase(),
      card.retailer,
      card.support,
      periodKey(card),
    ]);
    const group = groups.get(key) ?? [];
    group.push(card);
    groups.set(key, group);
  }
  return [...groups.entries()].sort(
    ([, [a]], [, [b]]) =>
      b!.periodStart.localeCompare(a!.periodStart) ||
      a!.number.localeCompare(b!.number, 'es', { numeric: true }),
  );
}

function monthsOf(campaigns: KamCampaign[], current: string) {
  const months = new Set([current]);
  for (const card of campaigns) {
    const cursor = new Date(card.periodStart.slice(0, 7) + '-01T00:00:00Z');
    while (
      Number.isFinite(cursor.getTime()) &&
      cursor.toISOString().slice(0, 10) <= card.periodEnd
    ) {
      months.add(cursor.toISOString().slice(0, 7));
      cursor.setUTCMonth(cursor.getUTCMonth() + 1);
    }
  }
  return [...months].sort().reverse();
}

export function KamCampaignTable({
  campaigns,
  admin,
  renderActions,
}: {
  campaigns: KamCampaign[];
  admin: boolean;
  renderActions: (card: KamCampaign) => ReactNode;
}) {
  const today = civilDate.format(new Date());
  const currentMonth = today.slice(0, 7);
  const [mode, setMode] = useState('month');
  const [month, setMonth] = useState(currentMonth);
  const [period, setPeriod] = useState('');
  const [search, setSearch] = useState('');
  const [state, setState] = useState('');
  const [commercial, setCommercial] = useState<string | null>(null);
  const periods = new Map(
    campaigns.map((card) => [periodKey(card), card.period]),
  );
  const commercials = [
    ...new Set(campaigns.flatMap((card) => card.commercials ?? [])),
  ].sort((a, b) => a.localeCompare(b, 'es'));
  const nextMonth = new Date(month + '-01T00:00:00Z');
  nextMonth.setUTCMonth(nextMonth.getUTCMonth() + 1);
  const monthEnd = nextMonth.toISOString().slice(0, 10);
  const query = searchKey(search);
  const filtered = campaigns.filter(
    (card) =>
      (!query ||
        searchKey(
          [card.client, card.advertiser, card.product, card.number].join(' '),
        ).includes(query)) &&
      (mode !== 'month' ||
        (card.periodStart < monthEnd && card.periodEnd >= month + '-01')) &&
      (mode !== 'period' || !period || periodKey(card) === period) &&
      (!state || statusOf(card, today) === state) &&
      (commercial === null || card.commercials?.includes(commercial)),
  );
  const rows = campaignRows(filtered);
  const chips: FilterChip[] = [];
  if (query)
    chips.push({
      key: 'search',
      label: 'Buscar',
      value: search,
      onRemove: () => setSearch(''),
    });
  if (mode === 'month')
    chips.push({
      key: 'month',
      label: 'Mes',
      value: monthLabel.format(new Date(month + '-01T00:00:00Z')),
      onRemove: () => setMode('all'),
    });
  if (mode === 'period' && period)
    chips.push({
      key: 'period',
      label: 'Catorcena',
      value: periods.get(period) ?? period,
      onRemove: () => setPeriod(''),
    });
  if (state)
    chips.push({
      key: 'state',
      label: 'Estado',
      value: state,
      onRemove: () => setState(''),
    });
  if (commercial !== null)
    chips.push({
      key: 'commercial',
      label: 'Comercial',
      value: commercialLabel(commercial),
      onRemove: () => setCommercial(null),
    });

  return (
    <>
      <FilterBar
        label="Filtros de campañas KAM"
        chips={chips}
        onClear={() => {
          setMode('all');
          setSearch('');
          setState('');
          setCommercial(null);
          setPeriod('');
        }}
        extra={
          <>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => {
                setMonth(currentMonth);
                setMode('month');
              }}
            >
              Restablecer periodo
            </button>
            <span className="fb-note">
              {rows.length} de {campaignRows(campaigns).length} campañas por
              catorcena
            </span>
          </>
        }
      >
        <FilterSearch
          label="Buscar"
          placeholder="Cliente, marca, producto o # Ekon…"
          value={search}
          onChange={setSearch}
        />
        <FilterSelect label="Periodo" value={mode} onChange={setMode}>
          <option value="month">Por mes</option>
          <option value="period">Por catorcena</option>
          <option value="all">Ver todo</option>
        </FilterSelect>
        {mode === 'month' && (
          <FilterSelect label="Mes" value={month} onChange={setMonth} active>
            {monthsOf(campaigns, currentMonth).map((value) => (
              <option key={value} value={value}>
                {monthLabel.format(new Date(value + '-01T00:00:00Z'))}
              </option>
            ))}
          </FilterSelect>
        )}
        {mode === 'period' && (
          <FilterSelect
            label="Catorcena"
            value={period}
            onChange={setPeriod}
            active={Boolean(period)}
          >
            <option value="">Todas las catorcenas</option>
            {[...periods.entries()]
              .sort(([a], [b]) => b.localeCompare(a))
              .map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
          </FilterSelect>
        )}
        <FilterSelect
          label="Estado"
          value={state}
          onChange={setState}
          active={Boolean(state)}
        >
          <option value="">Todos</option>
          {statuses.map((value) => (
            <option key={value}>{value}</option>
          ))}
        </FilterSelect>
        {admin && (
          <FilterSelect
            label="Comercial de Ekon"
            value={commercial === null ? 'all' : 'name:' + commercial}
            onChange={(value) =>
              setCommercial(value === 'all' ? null : value.slice(5))
            }
            active={commercial !== null}
          >
            <option value="all">Todos</option>
            {commercials.map((name) => (
              <option key={name} value={'name:' + name}>
                {commercialLabel(name)}
              </option>
            ))}
          </FilterSelect>
        )}
      </FilterBar>
      {rows.length ? (
        <div className="diagnosis__table-wrap">
          <table className="catalog__table">
            <thead>
              <tr>
                <th scope="col">Cliente / producto</th>
                <th scope="col"># campaña Ekon</th>
                <th scope="col">Catorcena</th>
                <th scope="col">Estado</th>
                {admin && <th scope="col">Comercial</th>}
                <th scope="col">Descargas</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(([key, variants]) => (
                <CampaignRow
                  key={key}
                  variants={variants}
                  today={today}
                  admin={admin}
                  renderActions={renderActions}
                />
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p role="status">
          {campaigns.length
            ? 'Ninguna campaña coincide con los filtros.'
            : admin
              ? 'No hay campañas digitales para mostrar.'
              : 'Aún no hay campañas asignadas a tu cuenta.'}
        </p>
      )}
    </>
  );
}

function CampaignRow({
  variants,
  today,
  admin,
  renderActions,
}: {
  variants: KamCampaign[];
  today: string;
  admin: boolean;
  renderActions: (card: KamCampaign) => ReactNode;
}) {
  const [selected, select] = useState('');
  const ordered = [...variants].sort(
    (a, b) =>
      Number(Boolean(b.creativityId)) - Number(Boolean(a.creativityId)) ||
      a.creativityId.localeCompare(b.creativityId) ||
      a.id.localeCompare(b.id),
  );
  const card = ordered.find(({ id }) => id === selected) ?? ordered[0]!;
  const title = card.advertiser || card.client || card.number;
  const details = [
    ...new Set(
      [card.client, card.product].filter(
        (value) => value && searchKey(value) !== searchKey(title),
      ),
    ),
  ].join(' · ');
  const status = statusOf(card, today);
  const activeLines = card.lines?.filter((line) => !line.cancelled) ?? [];

  return (
    <tr>
      <td>
        <div className="avatar-cell">
          <EntityAvatar decorative label={toInitials(title)} />
          <div className="avatar-cell__text">
            <span className="avatar-cell__name">{title}</span>
            {details && <span className="avatar-cell__sub">{details}</span>}
          </div>
        </div>
      </td>
      <td>{card.number}</td>
      <td>{card.period}</td>
      <td>
        <span
          className={`badge ${status === 'Activa' ? 'badge-success' : status === 'Próxima' ? 'badge-info' : 'badge-muted'}`}
        >
          {status}
        </span>
      </td>
      {admin && (
        <td>
          {card.commercials?.map(commercialLabel).join(', ') ||
            'Sin comercial en Ekon'}
        </td>
      )}
      <td>
        {ordered.length > 1 && (
          <label>
            Creatividad{' '}
            <select
              value={card.id}
              onChange={(event) => select(event.target.value)}
            >
              {ordered.map((item, index) => (
                <option key={item.id} value={item.id}>
                  {item.creativityId ||
                    `Pendiente de creatividad (${index + 1})`}
                </option>
              ))}
            </select>
          </label>
        )}
        {ordered.length === 1 && !card.creativityId && (
          <span className="badge badge-warning">Pendiente de creatividad</span>
        )}
        {renderActions(card)}
        {admin && (
          <Link to={`/campanas-kam/${card.id}`}>
            Seguimiento · CMS{' '}
            {activeLines.filter((line) => line.checks.cms).length}/
            {activeLines.length}
          </Link>
        )}
      </td>
    </tr>
  );
}
