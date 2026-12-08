import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { GrassfishPlayerForm } from './GrassfishPlayerForm';

it('da de alta un player de Chedraui con su clave de tienda y cámara', async () => {
  const onSave = vi.fn().mockResolvedValue(undefined);
  render(
    <GrassfishPlayerForm busy={false} onSave={onSave} onClose={() => {}} />,
  );
  fireEvent.change(screen.getByLabelText('Box-ID'), {
    target: { value: 'box-1' },
  });
  fireEvent.change(screen.getByLabelText('Nombre del player'), {
    target: { value: 'Mundo E' },
  });
  fireEvent.change(screen.getByLabelText('Clave de tienda'), {
    target: { value: '0004' },
  });
  fireEvent.change(screen.getByLabelText('Location ID · Cámara 1'), {
    target: { value: '150583' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
  await waitFor(() =>
    expect(onSave).toHaveBeenCalledWith({
      boxId: 'BOX-1',
      name: 'Mundo E',
      cadena: 'Chedraui',
      storeKey: '0004',
      displayCount: 2,
      camera1: { locationId: 150583 },
      camera2: null,
      audienceMode: 'primary',
    }),
  );
});

it('mantiene fijo el Box-ID y permite editar los datos del player', async () => {
  const onSave = vi.fn().mockResolvedValue(undefined);
  const player = {
    boxId: 'BOX-1',
    name: 'Mundo E',
    cadena: 'Chedraui',
    storeKey: null,
    displayCount: 2,
    camera1: null,
    camera2: null,
    audienceMode: 'primary',
  } as const;
  render(
    <GrassfishPlayerForm
      player={player}
      busy={false}
      onSave={onSave}
      onClose={() => {}}
    />,
  );
  expect(screen.getByLabelText('Box-ID')).toHaveAttribute('readonly');
  fireEvent.change(screen.getByLabelText('Nombre del player'), {
    target: { value: 'Mundo E OUT' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
  await waitFor(() =>
    expect(onSave).toHaveBeenCalledWith({ ...player, name: 'Mundo E OUT' }),
  );
});
