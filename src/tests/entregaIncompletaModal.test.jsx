import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import EntregaIncompletaModal from '../pages/Panel/ingresar/components/EntregaIncompletaModal';

afterEach(cleanup);

describe('Ventana de datos pendientes para entrega', () => {
  it('explica todos los motivos y permite volver al formulario', () => {
    const close = vi.fn();
    render(<EntregaIncompletaModal faltantes={['Valor factura', 'Bultos (número entero positivo)', 'Número de factura o guía']} onClose={close} />);
    expect(screen.getByText('No se puede guardar la N.V.')).toBeTruthy();
    expect(screen.getByText('Valor factura')).toBeTruthy();
    expect(screen.getByText('Bultos (número entero positivo)')).toBeTruthy();
    expect(screen.getByText('Número de factura o guía')).toBeTruthy();
    expect(screen.getByText(/número de envío \(OT\) es opcional/i)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Volver y completar' }));
    expect(close).toHaveBeenCalledOnce();
  });
});
