import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { KamCampaign } from '@/services/kam';
import { KamCampaignTable } from './KamCampaignTable';

const card: KamCampaign = {
  id: 'mastercard-creative',
  number: '26801',
  client: 'WPP MÉXICO',
  advertiser: 'Mastercard',
  product: 'Mastercard',
  retailer: 'CHEDRAUI',
  support: 'MUPI DIGITAL',
  creativityId: '66844',
  period: 'C25 - 01/12/2026 a 14/12/2026',
  periodStart: '2026-12-01',
  periodEnd: '2026-12-14',
};

function show(admin = false) {
  vi.setSystemTime(new Date('2026-12-17T22:00:00Z'));
  render(
    <MemoryRouter>
      <KamCampaignTable
        admin={admin}
        campaigns={[
          card,
          { ...card, id: 'mastercard-pending', creativityId: '' },
          {
            ...card,
            id: 'cross-year',
            period: 'C1 - 29/12/2026 a 11/01/2027',
            periodStart: '2026-12-29',
            periodEnd: '2027-01-11',
          },
          {
            ...card,
            id: 'another',
            number: '1234',
            client: 'Otro cliente',
            advertiser: 'Otra marca',
            product: 'Otro producto',
          },
        ]}
        renderActions={(item) => <button>{item.id}</button>}
      />
    </MemoryRouter>,
  );
}

afterEach(() => vi.useRealTimers());

describe('Campañas KAM', () => {
  it('agrupa Mastercard por catorcena y cambia de registro sin perder descargas', () => {
    show(true);
    expect(screen.getAllByRole('row')).toHaveLength(4);
    const select = screen.getByLabelText('Creatividad');
    const row = within(select.closest('tr')!);
    expect(row.getByRole('button', { name: card.id })).toBeInTheDocument();
    fireEvent.change(select, { target: { value: 'mastercard-pending' } });
    expect(
      row.getByRole('button', { name: 'mastercard-pending' }),
    ).toBeInTheDocument();
    expect(row.getByRole('link', { name: /seguimiento/i })).toHaveAttribute(
      'href',
      '/campanas-kam/mastercard-pending',
    );
  });

  it('busca sin acentos y permite filtrar por vigencia cruzada, estado y catorcena', () => {
    show();
    fireEvent.change(screen.getByLabelText('Buscar'), {
      target: { value: 'wpp mexico' },
    });
    expect(screen.getAllByRole('row')).toHaveLength(3);
    fireEvent.change(screen.getByLabelText('Mes'), {
      target: { value: '2027-01' },
    });
    expect(screen.getAllByRole('row')).toHaveLength(2);
    expect(screen.getByRole('cell', { name: 'Próxima' })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Estado'), {
      target: { value: 'Finalizada' },
    });
    expect(screen.getByText(/ninguna campaña coincide/i)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Periodo'), {
      target: { value: 'period' },
    });
    fireEvent.change(screen.getByLabelText('Catorcena'), {
      target: { value: '2026-12-01/2026-12-14' },
    });
    expect(screen.getAllByRole('row')).toHaveLength(2);
    expect(
      screen.queryByLabelText('Comercial de Ekon'),
    ).not.toBeInTheDocument();
  });
});
