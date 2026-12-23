import { describe, expect, it, vi } from 'vitest';

const mocks=vi.hoisted(()=>({save:vi.fn()}));
vi.mock('../services/downloadService',()=>({downloadPdfDocument:(doc,name)=>mocks.save(doc,name)}));
import { exportDailyReportPdf } from '../pages/Panel/ingresar/dailyReportPdf';

describe('PDF del informe diario',()=>{
  it('genera un documento aun cuando no hay notas ni movimientos',async()=>{
    mocks.save.mockImplementation((doc,name)=>new Promise((resolve,reject)=>{try{doc.getBlob((blob)=>resolve({blob,name}));}catch(error){reject(error);}}));
    const report={fecha:'2026-12-23',generado_en:'2026-12-23T12:00:00Z',dias_alerta:2,en_proceso:0,shipping:0,nv_ingresaron_proceso:0,nuevas_en_proceso:0,nv_a_shipping:0,movimientos_a_shipping:0,vencidas:0,vence_hoy:0,por_vencer:0,sin_fecha:0,alertas_por_estado:[],activas:[],eventos:[]};
    const result=await exportDailyReportPdf(report);
    expect(result.name).toBe('Informe_diario_NV_2026-12-23.pdf');expect(result.blob.size).toBeGreaterThan(1000);
  },20000);
});
