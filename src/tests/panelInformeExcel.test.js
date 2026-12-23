import { describe, expect, it, vi } from 'vitest';
import * as XLSX from 'xlsx';

const mocks=vi.hoisted(()=>({save:vi.fn()}));
vi.mock('../services/downloadService',()=>({saveReportBlob:mocks.save}));
import { exportToExcel } from '../lib/exportExcel';
import { dailyReportSheets } from '../pages/Panel/ingresar/dailyReport';
vi.mock('../supabase',()=>({supabase:{}}));

describe('Excel del informe diario',()=>{
  it('genera hojas con resumen, alertas y detalle',async()=>{
    mocks.save.mockImplementation(async(blob)=>blob);
    const report={fecha:'2026-12-23',generado_en:'2026-12-23T12:00:00Z',dias_alerta:2,en_proceso:1,shipping:0,nv_ingresaron_proceso:1,movimientos_ingreso:1,nuevas_en_proceso:1,nv_a_shipping:0,movimientos_a_shipping:0,vencidas:1,vence_hoy:0,por_vencer:0,sin_fecha:0,alertas_por_estado:[{estado:'En Proceso',total:1,vencidas:1,vence_hoy:0,por_vencer:0,sin_fecha:0}],activas:[{nv_operacion:'00123',canal_operacion:'ptm',cliente:'Prueba',estado:'En Proceso',fecha_compromiso:'2026-12-22',alerta:'VENCIDA'}],eventos:[]};
    const blob=await exportToExcel({filename:'informe',sheets:dailyReportSheets(report)});
    const bytes=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=reject;reader.readAsArrayBuffer(blob);});
    const workbook=XLSX.read(bytes,{type:'array'});
    expect(workbook.SheetNames).toEqual(['Resumen','Alertas por estado','Activas','Movimientos del día']);
    const rows=XLSX.utils.sheet_to_json(workbook.Sheets.Activas);
    expect(rows[0]['N.V.']).toBe('00123');expect(rows[0].Alerta).toBe('VENCIDA');
  });
});
