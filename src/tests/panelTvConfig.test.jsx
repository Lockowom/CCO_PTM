import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const mock = vi.hoisted(() => ({
  user: { auth_uid: 'owner', rol: 'ADMIN' },
  config: { owner_auth_uid: 'owner', estados_ocultos: ['Entregado', 'NULA'] },
  update: vi.fn()
}));
vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ user: mock.user }) }));
vi.mock('react-router-dom', () => ({ useNavigate: () => vi.fn() }));
vi.mock('../pages/Panel/dash/dashData', () => ({ fetchTVEstados: async () => ({
  estados: [
    { estado: 'En Proceso', cantidad: 1, nvs: [{ nv: '1', canal: 'PTM', estado: 'En Proceso', tipoNv: 'N.V Ortopedia', cliente: 'Cliente', vendedor: '—', transportista: '—' }] },
    { estado: 'Entregado', cantidad: 1, nvs: [{ nv: '2', canal: 'PTM', estado: 'Entregado', cliente: 'Cliente', vendedor: '—', transportista: '—' }] }
  ], total: 2, urgentes: []
}) }));
vi.mock('../supabase', () => {
  const channel = { on: () => channel, subscribe: () => channel };
  return { supabase: {
    channel: () => channel, removeChannel: vi.fn(),
    from: () => ({
      select: () => ({ eq: () => ({ single: async () => ({ data: mock.config, error: null }) }) }),
      update: (value) => { mock.update(value); return { eq: () => ({ select: () => ({ single: async () => ({ data: { ...mock.config, ...value }, error: null }) }) }) }; }
    })
  } };
});
import TVDashboard from '../pages/Panel/tv/PanelTVReal';

afterEach(() => { cleanup(); mock.user = { auth_uid: 'owner', rol: 'ADMIN' }; mock.update.mockClear(); });
describe('configuración compartida del TV', () => {
  it('solo muestra el control al administrador designado y guarda estados ocultos', async () => {
    render(<TVDashboard />);
    fireEvent.click(await screen.findByRole('button', { name: 'Configurar estados' }));
    const entregado = screen.getByRole('checkbox', { name: 'Entregado' });
    expect(entregado).not.toBeChecked();
    fireEvent.click(entregado);
    fireEvent.click(screen.getByRole('button', { name: 'Guardar para todos' }));
    await waitFor(() => expect(mock.update).toHaveBeenCalledWith(expect.objectContaining({ estados_ocultos: ['NULA'] })));
  });
  it('no ofrece el control a otro administrador', async () => {
    mock.user = { auth_uid: 'otro', rol: 'ADMIN' };
    render(<TVDashboard />);
    await screen.findByText('Centro de Control Logístico');
    expect(screen.queryByRole('button', { name: 'Configurar estados' })).not.toBeInTheDocument();
  });
});
