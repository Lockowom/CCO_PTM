import { useState } from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import * as XLSX from 'xlsx';
import { parseFacturaClp, formatFacturaClp, facturaClpExcelValue } from '../pages/Panel/ingresar/clp';
import FacturaClpInput from '../pages/Panel/ingresar/components/FacturaClpInput';
import { sanitizePayload } from '../pages/Panel/ingresar/dataQuality';
import { exportToExcel } from '../lib/exportExcel';

const save = vi.hoisted(() => vi.fn());
vi.mock('../services/downloadService', () => ({ saveReportBlob: save }));
afterEach(() => { cleanup(); save.mockReset(); });

describe('Valor factura CLP', () => {
  it('acepta pesos enteros y formato chileno sin alterar el importe', () => {
    for (const input of ['439285', '439.285', '$ 439.285']) {
      expect(parseFacturaClp(input)).toEqual({ value: '439285', error: '' });
    }
    expect(parseFacturaClp('439.285,00').value).toBe('439285.00');
    expect(parseFacturaClp('1.234,50').value).toBe('1234.50');
    expect(formatFacturaClp('1234.50')).toBe('1.234,50');
    expect(sanitizePayload({ valorFactura: parseFacturaClp('1.234,50').value }).valorFactura).toBe(1234.5);
    expect(parseFacturaClp('')).toEqual({ value: '', error: '' });
    expect(parseFacturaClp('0').value).toBe('0');
    expect(formatFacturaClp('439285')).toBe('439.285');
  });
  it('rechaza signos, fracciones, separadores ambiguos y valores inseguros', () => {
    for (const value of ['-1', '439,285', '1.23', '9.007.199.254.740.992']) {
      expect(parseFacturaClp(value).error).toBeTruthy();
    }
  });
  it('conserva valores históricos con decimales en pantalla y al guardar', () => {
    expect(formatFacturaClp(1234.5)).toBe('1.234,5');
    expect(sanitizePayload({ valorFactura: '1234.5' }).valorFactura).toBe(1234.5);
    expect(facturaClpExcelValue('1234.5')).toBe(1234.5);
    expect(sanitizePayload({ valorFactura: '' }).valorFactura).toBeNull();
  });
  it('muestra un campo legible y evita convertir valores inválidos', () => {
    const validity = vi.fn();
    function Form() {
      const [value, setValue] = useState('');
      return <FacturaClpInput value={value} onChange={setValue} onValidityChange={validity} />;
    }
    render(<Form />);
    const input = screen.getByRole('textbox', { name: /valor factura/i });
    fireEvent.change(input, { target: { value: '439285' } });
    expect(input.value).toBe('439.285');
    fireEvent.change(input, { target: { value: '439,285' } });
    expect(screen.getByRole('alert').textContent).toContain('dos decimales');
    expect(input.value).toBe('439,285');
    expect(validity).toHaveBeenLastCalledWith(false);
    fireEvent.change(input, { target: { value: '1.234,50' } });
    expect(input.value).toBe('1.234,50');
    expect(validity).toHaveBeenLastCalledWith(true);
  });
  it('crea una celda Excel numérica con formato de moneda', async () => {
    save.mockImplementation(async (blob) => blob);
    const blob = await exportToExcel({ filename: 'NV', sheets: [{ name: 'NV', rows: [
      { NV: '001', 'VALOR FACTURA': 439285 }, { NV: '002', 'VALOR FACTURA': 1234.5 }
    ], columnFormats: { 'VALOR FACTURA': '"$" #,##0.##' } }] });
    const bytes = await new Promise((resolve, reject) => {
      const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = reject; reader.readAsArrayBuffer(blob);
    });
    const book = XLSX.read(bytes, { type: 'array', cellNF: true });
    const ws = book.Sheets.NV;
    expect(ws.B2.t).toBe('n');
    expect(ws.B2.v).toBe(439285);
    expect(ws.B2.z).toBe('"$" #,##0.##');
    expect(ws.B3.v).toBe(1234.5);
  });
});
