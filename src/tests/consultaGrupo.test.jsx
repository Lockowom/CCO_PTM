import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import ConsultaGrupo from '../pages/Queries/ConsultaGrupo';

const rpc = vi.hoisted(() => vi.fn());
vi.mock('../supabase', () => ({ supabase: { rpc } }));
afterEach(() => { cleanup(); rpc.mockReset(); });

describe('Consulta de grupos', () => {
  it('muestra el SKU y su grupo', async () => {
    rpc.mockResolvedValue({ data: [{ codigo: '0AD76650105S', producto: 'Ensamble', grupo: 'EQUIPOS DE DIAGNOSTICO' }], error: null });
    render(<ConsultaGrupo />);
    const input = screen.getByPlaceholderText(/N010500005/);
    fireEvent.change(input, { target: { value: '0AD76650105S' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(await screen.findByText('EQUIPOS DE DIAGNOSTICO')).toBeTruthy();
    expect(rpc).toHaveBeenCalledWith('consultar_grupo', { p_q: '0AD76650105S', p_limit: 30 });
  });
  it('explica el error y permite reintentar', async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { message: 'network' } })
      .mockResolvedValueOnce({ data: [{ codigo: 'SKU1', grupo: 'GRUPO' }], error: null });
    render(<ConsultaGrupo />);
    const input = screen.getByPlaceholderText(/N010500005/);
    fireEvent.change(input, { target: { value: 'SKU1' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(await screen.findByRole('alert')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    await waitFor(() => expect(screen.getByText('GRUPO')).toBeTruthy());
  });
  it('no deja que una consulta anterior sobrescriba la búsqueda más reciente', async () => {
    let finishFirst;
    rpc.mockImplementationOnce(() => new Promise((resolve) => { finishFirst = resolve; }))
      .mockResolvedValueOnce({ data: [{ codigo: 'NUEVO', grupo: 'ACTUAL' }], error: null });
    render(<ConsultaGrupo />);
    const input = screen.getByPlaceholderText(/N010500005/);
    fireEvent.change(input, { target: { value: 'ANTIGUO' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    fireEvent.change(input, { target: { value: 'NUEVO' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(await screen.findByText('ACTUAL')).toBeTruthy();
    finishFirst({ data: [{ codigo: 'ANTIGUO', grupo: 'VIEJO' }], error: null });
    await waitFor(() => expect(screen.queryByText('VIEJO')).toBeNull());
    expect(screen.getByText('ACTUAL')).toBeTruthy();
  });
});
