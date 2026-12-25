import { afterEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ saved: vi.fn() }));
vi.mock('../services/downloadService', () => ({
  downloadPdfDocument: (doc, name) => new Promise((resolve, reject) => {
    try { doc.getBlob((blob) => { mocks.saved(blob, name); resolve(); }); } catch (error) { reject(error); }
  }),
  saveReportBlob: (blob, name) => { mocks.saved(blob, name); return Promise.resolve(); }
}));
import { downloadRendicionExcel, downloadRendicionPDF } from '../lib/exportRendicion';
import * as XLSX from 'xlsx';

const data = { rendicion: { folio_texto:'REN-2026-000001', fecha_rendicion:'2026-12-23', responsable_nombre:'Oscar Leiva', centro_costo_codigo:'1-06', total:1250 }, items:[{ fecha:'2026-12-22', numero_documento:'00123', descripcion:'Pasaje', categoria_nombre:'Transporte', monto:1250 }], fotos:[] };
afterEach(() => { vi.unstubAllGlobals(); mocks.saved.mockClear(); });

describe('descargas reales de rendición', () => {
  it('genera un PDF con las fuentes instaladas', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('sin imagen')));
    await downloadRendicionPDF(data);
    expect(mocks.saved).toHaveBeenCalledOnce();
    expect(mocks.saved.mock.calls[0][0].size).toBeGreaterThan(1000);
    expect(mocks.saved.mock.calls[0][1]).toBe('REN-2026-000001.pdf');
  }, 20000);
  it('genera un Excel legible con número de documento y monto', async () => {
    await downloadRendicionExcel(data);
    const blob=mocks.saved.mock.calls[0][0];
    const bytes=await new Promise((resolve,reject)=>{ const reader=new FileReader(); reader.onload=()=>resolve(reader.result); reader.onerror=reject; reader.readAsArrayBuffer(blob); });
    const wb=XLSX.read(bytes,{type:'array'});
    const sheet=wb.Sheets['Rendición'];
    expect(sheet.C12.v).toBe('00123');
    expect(sheet.G12.v).toBe(1250);
  });
});
