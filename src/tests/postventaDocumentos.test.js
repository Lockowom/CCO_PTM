import { describe, expect, it, vi } from 'vitest';
vi.mock('../supabase', () => ({ supabase: {} }));
import { validarDocumentoPostventa } from '../services/postventaDocumentosService';
import { puedeVerCorreosPostventa } from '../domain/access/postventaMailAccess';

describe('documentos y acceso a correos de Postventa', () => {
  it('acepta PDF y Excel, y rechaza formatos no autorizados o vacíos', () => {
    expect(validarDocumentoPostventa(new File(['a'], 'cotización.PDF'))).toBe('application/pdf');
    expect(validarDocumentoPostventa(new File(['a'], 'cotizacion.xlsx'))).toContain('spreadsheet');
    expect(() => validarDocumentoPostventa(new File(['a'], 'codigo.exe'))).toThrow(/PDF o Excel/);
    expect(() => validarDocumentoPostventa(new File([], 'vacio.pdf'))).toThrow(/15 MB/);
  });
  it('muestra la bandeja únicamente a la cuenta administrativa designada', () => {
    expect(puedeVerCorreosPostventa({rol:'ADMIN',email:'ADMIN@SISTEMA.COM'})).toBe(true);
    expect(puedeVerCorreosPostventa({rol:'ADMIN',email:'otra@empresa.cl'})).toBe(false);
    expect(puedeVerCorreosPostventa({rol:'OPERADOR',email:'admin@sistema.com'})).toBe(false);
    expect(puedeVerCorreosPostventa(null)).toBe(false);
  });
});
