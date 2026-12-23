import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { dailyReportSheets, reportIsComplete, puedeVerInformeDiario } from '../pages/Panel/ingresar/dailyReport';

const mocks=vi.hoisted(()=>({rpc:vi.fn(),excel:vi.fn()}));
vi.mock('../supabase',()=>({supabase:{rpc:mocks.rpc}}));
vi.mock('../lib/exportExcel',()=>({exportToExcel:mocks.excel}));
import InformeDiarioNV from '../pages/Panel/ingresar/components/InformeDiarioNV';
afterEach(()=>{cleanup();vi.clearAllMocks();});

const report={fecha:'2026-12-23',generado_en:'2026-12-23T12:00:00Z',dias_alerta:2,en_proceso:1,shipping:1,nuevas_en_proceso:1,nv_ingresaron_proceso:1,movimientos_ingreso:1,nv_a_shipping:1,movimientos_a_shipping:2,vencidas:1,vence_hoy:1,por_vencer:0,sin_fecha:0,alertas_por_estado:[{estado:'En Proceso',total:1,vencidas:1,vence_hoy:0,por_vencer:0,sin_fecha:0},{estado:'Shipping',total:1,vencidas:0,vence_hoy:1,por_vencer:0,sin_fecha:0}],activas_total:2,eventos_total:1,activas:[{id:1,nv_operacion:'123',canal_operacion:'ptm',cliente:'Cliente A',estado:'En Proceso',fecha_compromiso:'2026-12-22',alerta:'VENCIDA'},{id:2,nv_operacion:'456',canal_operacion:'orange',cliente:'Cliente B',estado:'Shipping',fecha_compromiso:'2026-12-23',alerta:'VENCE_HOY'}],eventos:[{id:3,nv_operacion:'123',canal_operacion:'ptm',cliente:'Cliente A',accion:'create',ts:'2026-12-23T12:00:00Z'}]};

describe('Informe diario N.V.',()=>{
  it('muestra el informe solo a la cuenta administradora autorizada',()=>{
    expect(puedeVerInformeDiario({rol:'ADMIN',email:'ADMIN@SISTEMA.COM'})).toBe(true);
    expect(puedeVerInformeDiario({rol:'ADMIN',email:'otro@ejemplo.cl'})).toBe(false);
    expect(puedeVerInformeDiario({rol:'OPERADOR',email:'admin@sistema.com'})).toBe(false);
    expect(puedeVerInformeDiario(null)).toBe(false);
  });
  it('distingue totales, movimientos y vencidas y permite filtrarlas',async()=>{
    mocks.rpc.mockResolvedValue({data:report,error:null});render(<InformeDiarioNV />);
    expect(await screen.findByText(/N.V. a Shipping hoy/)).toBeTruthy();
    expect(screen.getByText(/1 ingresos y 2 movimientos a Shipping/)).toBeTruthy();
    expect(screen.getByText('Cliente B')).toBeTruthy();
    fireEvent.click(screen.getByRole('button',{name:/Vencidas/}));
    expect(screen.getByText('Cliente A')).toBeTruthy();expect(screen.queryByText('Cliente B')).toBeNull();
    expect(mocks.rpc).toHaveBeenCalledWith('panel_informe_diario_nv',{p_dias_alerta:2});
  });
  it('informa la ausencia de la función sin presentar ceros como datos',async()=>{
    mocks.rpc.mockResolvedValue({data:null,error:{code:'PGRST202'}});render(<InformeDiarioNV />);
    expect(await screen.findByRole('alert')).toHaveTextContent('necesita instalar');
    expect(screen.queryByText('En Proceso actuales')).toBeNull();
  });
  it('impide exportar si falta parte del detalle y prepara hojas diferenciadas',async()=>{
    expect(reportIsComplete(report)).toBe(true); expect(dailyReportSheets(report).map((s)=>s.name)).toEqual(['Resumen','Alertas por estado','Activas','Movimientos del día']);
    expect(reportIsComplete({...report,activas_total:null})).toBe(false);
    mocks.rpc.mockResolvedValue({data:{...report,activas_total:1001},error:null});render(<InformeDiarioNV />);
    expect(await screen.findByText(/descarga está deshabilitada/)).toBeTruthy();
    expect(screen.getByRole('button',{name:'Descargar Excel'})).toBeDisabled();
  });
});
