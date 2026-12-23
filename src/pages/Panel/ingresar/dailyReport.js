import { supabase } from '../../../supabase';

export async function fetchDailyReport(days) {
  const {data,error}=await supabase.rpc('panel_informe_diario_nv',{p_dias_alerta:days});
  if(error) throw error;
  if(!data || !Array.isArray(data.activas) || !Array.isArray(data.eventos) || !Array.isArray(data.alertas_por_estado)) throw new Error('Respuesta incompleta del informe.');
  return data;
}

export function dailyReportSheets(report) {
  const summary=[
    ['Fecha de Chile',report.fecha],['Actualizado hora Chile',new Date(report.generado_en).toLocaleString('es-CL',{timeZone:'America/Santiago'})],['En Proceso actuales',report.en_proceso],['Shipping actuales',report.shipping],
    ['N.V. ingresadas En Proceso',report.nv_ingresaron_proceso],['Movimientos de ingreso En Proceso',report.movimientos_ingreso],['N.V. nuevas En Proceso',report.nuevas_en_proceso],['N.V. de En Proceso a Shipping',report.nv_a_shipping],['Movimientos a Shipping',report.movimientos_a_shipping],
    ['Vencidas',report.vencidas],['Vencen hoy',report.vence_hoy],['Por vencer',report.por_vencer],['Sin fecha de compromiso',report.sin_fecha],['Días calendario de alerta',report.dias_alerta],['Criterio de alertas','Fecha de compromiso; no descuenta pausas de Shipping'],['Fuente','Operaciones vigentes y bitácora CCO, según permisos']
  ].map(([Indicador,Valor])=>({Indicador,Valor}));
  const active=report.activas.map((r)=>({'N.V.':r.nv_operacion,Canal:r.canal_operacion,Cliente:r.cliente,Estado:r.estado,'Fecha compromiso':r.fecha_compromiso || '',Alerta:r.alerta,'Pausa Shipping':r.shipping_subestado || ''}));
  const events=report.eventos.map((r)=>({'N.V.':r.nv_operacion,Canal:r.canal_operacion,Cliente:r.cliente,Evento:r.accion==='create'?'Nueva En Proceso':r.estado_nuevo==='En Proceso'?'Ingreso a En Proceso':'En Proceso → Shipping',Hora:new Date(r.ts).toLocaleString('es-CL',{timeZone:'America/Santiago'})}));
  const alerts=report.alertas_por_estado.map((r)=>({Estado:r.estado,Total:r.total,Vencidas:r.vencidas,'Vencen hoy':r.vence_hoy,'Por vencer':r.por_vencer,'Sin fecha':r.sin_fecha}));
  return [{name:'Resumen',rows:summary},{name:'Alertas por estado',rows:alerts},{name:'Activas',rows:active},{name:'Movimientos del día',rows:events}];
}

export function reportIsComplete(report) {
  return Number.isSafeInteger(report?.activas_total) && Number.isSafeInteger(report?.eventos_total) && Array.isArray(report?.activas) && Array.isArray(report?.eventos) && report.activas_total===report.activas.length && report.eventos_total===report.eventos.length;
}
export function puedeVerInformeDiario(user) {
  return user?.rol === 'ADMIN' && (user?.email || '').trim().toLowerCase() === 'admin@sistema.com';
}
