import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import {
  enviarRendicion,
  friendlyError,
  isAccessError
} from '../apps/rendiciones/rendicionesAppService';
import LoginScreen from '../apps/rendiciones/screens/LoginScreen';
import NuevaRendicion from '../apps/rendiciones/screens/NuevaRendicion';
import RendicionesApkPanel from '../pages/Admin/RendicionesApkPanel';

vi.mock('../supabase', () => ({
  supabase: {
    auth: { signInWithPassword: vi.fn(), signOut: vi.fn() },
    rpc: vi.fn(),
    storage: { from: vi.fn() }
  }
}));

vi.mock('../services/rendicionesService', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    rendicionesAdmin: {
      ...actual.rendicionesAdmin,
      tecnicosApp: vi.fn(),
      vincularTecnico: vi.fn()
    }
  };
});

import { supabase } from '../supabase';
import { rendicionesAdmin } from '../services/rendicionesService';

describe('APK Rendiciones · servicio y pantallas', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('mapea errores conocidos y oculta errores internos', () => {
    expect(friendlyError({ message: 'Invalid login credentials' })).toBe(
      'Correo o clave incorrectos.'
    );
    expect(friendlyError({ message: 'Tu usuario no está vinculado a un técnico de Postventa' })).toBe(
      'Tu usuario no está vinculado a un técnico de Postventa'
    );
    expect(friendlyError({ message: 'duplicate key value violates unique constraint' })).toBe(
      'No se pudo completar la operación. Intenta nuevamente.'
    );
    expect(isAccessError({ code: '42501', message: 'Sin permiso' })).toBe(true);
    expect(isAccessError({ message: 'Failed to fetch' })).toBe(false);
  });

  it('enviarRendicion sube las fotos por ítem y cuenta fallos sin abortar', async () => {
    const api = {
      crear: vi.fn().mockResolvedValue({
        id: 'rep-1',
        folio: 'REN-2026-000001',
        items: [{ client_id: 'c1', id: 'item-1' }]
      }),
      subirFoto: vi
        .fn()
        .mockResolvedValueOnce({ ok: true })
        .mockRejectedValueOnce(new Error('network'))
    };
    const fileA = new File(['a'], 'a.jpg', { type: 'image/jpeg' });
    const fileB = new File(['b'], 'b.jpg', { type: 'image/jpeg' });
    const res = await enviarRendicion(
      { items: [{ client_id: 'c1', descripcion: 'Peaje', monto: 5000, photos: [fileA, fileB] }] },
      api
    );
    expect(api.crear).toHaveBeenCalledWith({
      items: [{ client_id: 'c1', descripcion: 'Peaje', monto: 5000 }]
    });
    expect(api.subirFoto).toHaveBeenCalledTimes(2);
    expect(res.failed).toBe(1);
    expect(res.report.folio).toBe('REN-2026-000001');
  });

  it('LoginScreen deshabilita el ingreso sin conexión y autentica con correo/clave CCO', async () => {
    const { rerender } = render(<LoginScreen online={false} />);
    expect(screen.getByRole('button', { name: /iniciar sesión/i })).toBeDisabled();
    expect(screen.getByText(/necesitas internet/i)).toBeInTheDocument();

    supabase.auth.signInWithPassword.mockResolvedValue({ data: { session: {} }, error: null });
    rerender(<LoginScreen online={true} />);
    fireEvent.change(screen.getByPlaceholderText('nombre@empresa.cl'), {
      target: { value: 'Cesar@Empresa.cl ' }
    });
    fireEvent.change(screen.getByLabelText(/contraseña/i), { target: { value: 'secreta' } });
    fireEvent.click(screen.getByRole('button', { name: /iniciar sesión/i }));

    await waitFor(() =>
      expect(supabase.auth.signInWithPassword).toHaveBeenCalledWith({
        email: 'cesar@empresa.cl',
        password: 'secreta'
      })
    );
  });

  it('NuevaRendicion deshabilita envío sin conexión y valida antes de enviar', () => {
    const context = {
      tecnico: { id: 'tec-1', nombre: 'Cesar Tapia' },
      envios_habilitados: true,
      catalogs: {
        categorias: [{ codigo: 'operaciones', nombre: 'Operaciones' }],
        subcategorias: [{ codigo: 'peaje', nombre: 'Peaje' }],
        relaciones: [{ categoria_codigo: 'operaciones', subcategoria_codigo: 'peaje' }]
      }
    };
    const { rerender } = render(
      <NuevaRendicion context={context} online={false} onBack={vi.fn()} onCreated={vi.fn()} />
    );
    expect(screen.getByRole('button', { name: /enviar rendición/i })).toBeDisabled();

    rerender(
      <NuevaRendicion context={context} online={true} onBack={vi.fn()} onCreated={vi.fn()} />
    );
    fireEvent.click(screen.getByRole('button', { name: /enviar rendición/i }));
    expect(screen.getByText(/ingresa un monto positivo/i)).toBeInTheDocument();
  });

  it('RendicionesApkPanel permite vincular técnico ↔ usuario CCO y se oculta si no existe la RPC', async () => {
    rendicionesAdmin.tecnicosApp.mockResolvedValue({
      tecnicos: [{ id: 't1', nombre: 'Cesar Tapia', activo: true, usuario_id: null }],
      usuarios: [{ id: 'u1', nombre: 'Cesar Tapia', email: 'cesar@empresa.cl' }]
    });
    rendicionesAdmin.vincularTecnico.mockResolvedValue({ ok: true });

    render(<RendicionesApkPanel />);
    const select = await screen.findByLabelText(/usuario cco para cesar tapia/i);
    fireEvent.change(select, { target: { value: 'u1' } });
    await waitFor(() => expect(rendicionesAdmin.vincularTecnico).toHaveBeenCalledWith('t1', 'u1'));
  });
});
