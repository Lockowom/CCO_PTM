import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

vi.mock('../supabase', () => ({ supabase: {} }));

import { buscarOperacionesUltraLocal, mapOperacionRow } from '../pages/Panel/ingresar/ingresarService';
import OrangeAsociada from '../pages/Panel/ingresar/components/OrangeAsociada';
import FormNV from '../pages/Panel/ingresar/components/FormNV';
import { useFormNVStore } from '../pages/Panel/ingresar/store/useFormNVStore';

afterEach(() => { cleanup(); useFormNVStore.getState().reset(); });

describe('N.V. Orange asociada', () => {
  it('conserva la operación PTM y permite encontrarla por cualquiera de sus dos números', () => {
    const item = mapOperacionRow({ id: 1, nv_ptm: 98857, nv_orange: '004521', estado: 'Shipping' });
    expect(item).toMatchObject({ canal: 'ptm', nv: '98857', nvOrangeAsociada: '004521' });
    expect(buscarOperacionesUltraLocal([item], '004521')).toEqual([item]);
    expect(buscarOperacionesUltraLocal([item], '98857')).toEqual([item]);
    expect(buscarOperacionesUltraLocal([item], '999999')).toEqual([]);
  });

  it('no convierte una N.V. Orange independiente en una asociación PTM', () => {
    expect(mapOperacionRow({ id: 2, nv_orange: '1234' })).toMatchObject({ canal: 'orange', nvOrangeAsociada: '' });
  });

  it('muestra el número asociado sin inventar un dato ausente', () => {
    const view = render(<OrangeAsociada numero="004521" />);
    expect(screen.getByText('N.V. Orange asociada: 004521')).toBeTruthy();
    view.rerender(<OrangeAsociada numero="" />);
    expect(screen.queryByText(/N.V. Orange asociada/)).toBeNull();
  });

  it('valida el número escrito tanto con el botón como con Enter', () => {
    useFormNVStore.setState({ mode: 'create', orangeAssociationRequired: true, orangeAssociationNv: '1023' });
    const lookup = vi.fn();
    render(<FormNV options={{}} transportistasOpts={[]} vendedoresMaestro={[]} onLookupOrange={lookup} />);
    fireEvent.click(screen.getByRole('button', { name: 'Validar' }));
    expect(lookup).toHaveBeenLastCalledWith('1023');
    fireEvent.keyDown(screen.getByPlaceholderText('Ej. 1017'), { key: 'Enter', code: 'Enter' });
    expect(lookup).toHaveBeenCalledTimes(2);
    expect(lookup).toHaveBeenLastCalledWith('1023');
  });
});
