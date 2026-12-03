import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

vi.mock('../supabase', () => ({
  supabase: {
    rpc: vi.fn()
  }
}));

import {
  esTransfarma,
  getSeguimientoTransfarma,
  SeguimientoTransfarma,
  TRANSFARMA_TRACKING_URL
} from '../pages/Public/ConsultaNV';

describe('seguimiento público de Transfarma', () => {
  it('reconoce Transfarma sin depender de mayúsculas, espacios o acentos', () => {
    expect(esTransfarma('Transfarma')).toBe(true);
    expect(esTransfarma('  TRANSFARMA Chile  ')).toBe(true);
    expect(esTransfarma('Transfárma')).toBe(true);
  });

  it('no habilita el enlace de Transfarma para otro transportista', () => {
    expect(esTransfarma('Marchant')).toBe(false);
    expect(getSeguimientoTransfarma({ transportista: 'Marchant', numero_envio: 'OT-123' })).toBeNull();
  });

  it('expone la OT/número de envío y el portal oficial solo para Transfarma', () => {
    expect(
      getSeguimientoTransfarma({ transportista: 'Transfarma', numero_envio: ' 262479856 ' })
    ).toEqual({
      numeroEnvio: '262479856',
      trackingUrl: TRANSFARMA_TRACKING_URL
    });
  });

  it('conserva el enlace cuando Transfarma aún no informa una OT', () => {
    expect(getSeguimientoTransfarma({ transportista: 'Transfarma', numero_envio: null })).toEqual({
      numeroEnvio: null,
      trackingUrl: TRANSFARMA_TRACKING_URL
    });
  });

  it('muestra la OT y el enlace oficial dentro de la tarjeta Transfarma', () => {
    render(<SeguimientoTransfarma operacion={{ transportista: 'Transfarma', numero_envio: '262479856' }} />);

    expect(screen.getByText('OT / N° de envío')).toBeInTheDocument();
    expect(screen.getByText('262479856')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /consultar seguimiento en transfarma/i })).toHaveAttribute(
      'href',
      TRANSFARMA_TRACKING_URL
    );
  });

  it('no renderiza el bloque de seguimiento para otro transportista', () => {
    const { container } = render(
      <SeguimientoTransfarma operacion={{ transportista: 'Marchant', numero_envio: 'OT-123' }} />
    );

    expect(container).toBeEmptyDOMElement();
  });
});
