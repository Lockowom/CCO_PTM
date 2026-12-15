import { describe, expect, it } from 'vitest';
import { faltantesEntregaServidor, problemaEntrega, requisitosEntrega } from '../pages/Panel/ingresar/requisitosEntrega';
import { preflightGuardar } from '../pages/Panel/ingresar/preflight';

const valid = { estado: 'Entregado', valorFactura: '0', bultos: '2', fechaFacturacion: '2026-12-15', fechaDespacho: '2026-12-15', factura: '00123', guia: '', numeroEnvio: '' };

describe('Requisitos para Entregado', () => {
  it('permite factura o guía y no requiere OT', () => {
    expect(problemaEntrega(valid)).toBeNull();
    expect(problemaEntrega({ ...valid, factura: '', guia: 'G-99' })).toBeNull();
    expect(problemaEntrega({ ...valid, factura: '001', guia: '002' })).toBeNull();
  });
  it('exige valor, fechas, bultos enteros positivos y un documento con número', () => {
    const missing = requisitosEntrega({ ...valid, valorFactura: '', bultos: '0', fechaFacturacion: '', fechaDespacho: '', factura: '', guia: '' });
    expect(missing).toHaveLength(5);
    expect(problemaEntrega({ ...valid, bultos: '-1' })).not.toBeNull();
    expect(problemaEntrega({ ...valid, bultos: '1.5' })).not.toBeNull();
    expect(problemaEntrega({ ...valid, bultos: '1e2' })).not.toBeNull();
    expect(problemaEntrega({ ...valid, factura: ' ', guia: 'abc' })).not.toBeNull();
    expect(problemaEntrega({ ...valid, valorFactura: null })).not.toBeNull();
    expect(problemaEntrega({ ...valid, fechaFacturacion: '2026-02-30' })).not.toBeNull();
    expect(problemaEntrega({ ...valid, fechaFacturacion: '15/12/2026' })).toBeNull();
  });
  it('no agrega requisitos a otros estados', () => {
    for (const estado of ['En Proceso', 'Shipping', 'En Ruta']) expect(problemaEntrega({ estado })).toBeNull();
  });
  it('reconoce los motivos enviados por el servidor', () => {
    expect(faltantesEntregaServidor('Para marcar como Entregado completa: Valor factura, Fecha de despacho.'))
      .toEqual(['Valor factura', 'Fecha de despacho']);
    expect(faltantesEntregaServidor('Error de conexión')).toBeNull();
  });
  it('bloquea el guardado del formulario y entrega todos los motivos a la ventana', () => {
    const state = { ...valid, mode: 'update', lookupResult: { found: true, data: { estado: 'En Ruta' } }, valorFactura: '', bultos: '', factura: '', guia: '' };
    const result = preflightGuardar(state, { autoFill: { cliente: 'Cliente' } });
    const problem = result.problems.find((item) => item.code === 'ENTREGA_DATOS_REQUERIDOS');
    expect(result.ok).toBe(false);
    expect(problem.faltantes).toEqual(['Valor factura', 'Bultos (número entero positivo)', 'Número de factura o guía']);
  });
});
