import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import ConfirmarUbicaciones from '../pages/Inbound/ConfirmarUbicaciones';

afterEach(cleanup);

describe('Confirmación de ubicaciones visuales', () => {
  it('muestra la cantidad y confirma solo con una acción explícita', () => {
    const confirm = vi.fn();
    const cancel = vi.fn();
    render(<ConfirmarUbicaciones count={2} onConfirm={confirm} onCancel={cancel} />);
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(screen.getByText(/Guardar 2 registros de la cola/)).toBeTruthy();
    expect(confirm).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar guardado' }));
    expect(confirm).toHaveBeenCalledOnce();
    expect(cancel).not.toHaveBeenCalled();
  });

  it('permite volver sin guardar', () => {
    const confirm = vi.fn();
    const cancel = vi.fn();
    render(<ConfirmarUbicaciones count={1} onConfirm={confirm} onCancel={cancel} />);
    fireEvent.click(screen.getByRole('button', { name: 'Volver' }));
    expect(cancel).toHaveBeenCalledOnce();
    expect(confirm).not.toHaveBeenCalled();
  });
});
