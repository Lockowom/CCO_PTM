import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import FiltroTiposNV from '../pages/Panel/ingresar/components/FiltroTiposNV';
import { filtrarTipoNv, resumirTiposNv } from '../pages/Panel/tv/tvTipos';

function Fixture() {
  const [tipo, setTipo] = useState('Todos');
  const notas = [{ nv: '1', tipoNv: 'N.V Ortopedia' }, { nv: '2', tipoNv: '' }];
  return <><FiltroTiposNV conteoTipos={resumirTiposNv(notas, ['N.V Ortopedia', 'Sin clasificar'])} total={notas.length} valor={tipo} onChange={setTipo} /><div>{filtrarTipoNv(notas, tipo).map((n) => <span key={n.nv}>N.V {n.nv}</span>)}</div></>;
}

describe('filtro de tipos de N.V.', () => {
  it('filtra las notas y permite volver a todos sin alterar los conteos', () => {
    render(<Fixture />);
    fireEvent.click(screen.getByRole('button', { name: 'N.V Ortopedia: 1' }));
    expect(screen.getByText('N.V 1')).toBeInTheDocument();
    expect(screen.queryByText('N.V 2')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sin clasificar: 1' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Todos: 2' }));
    expect(screen.getByText('N.V 2')).toBeInTheDocument();
  });
});
