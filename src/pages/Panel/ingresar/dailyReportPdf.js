import { downloadPdfDocument } from '../../../services/downloadService';

export async function exportDailyReportPdf(report) {
  const [maker,fontsModule]=await Promise.all([import('pdfmake/build/pdfmake'),import('pdfmake/build/vfs_fonts')]);
  const pdf=maker.default || maker; const fonts=fontsModule.default || fontsModule;
  const vfs=fonts.pdfMake?.vfs || fonts.vfs || (fonts['Roboto-Regular.ttf'] ? fonts : null);
  if(!vfs) throw new Error('No se pudieron cargar las fuentes del PDF.');
  pdf.vfs=vfs;
  const table=(headers,rows)=>({table:{headerRows:1,widths:headers.map(()=>'*'),body:[headers.map((text)=>({text,bold:true,fillColor:'#f1f5f9'})),...rows]},layout:'lightHorizontalLines',fontSize:8,margin:[0,4,0,12]});
  const active=report.activas.map((r)=>[String(r.nv_operacion || '—'),String(r.canal_operacion || '—'),String(r.cliente || '—'),String(r.estado || '—'),String(r.fecha_compromiso || 'Sin fecha'),String(r.alerta || '—')]);
  const events=report.eventos.map((r)=>[String(r.nv_operacion || '—'),String(r.canal_operacion || '—'),r.accion==='create'?'Nueva En Proceso':r.estado_nuevo==='En Proceso'?'Ingreso a En Proceso':'En Proceso a Shipping',new Date(r.ts).toLocaleString('es-CL',{timeZone:'America/Santiago'})]);
  const alerts=report.alertas_por_estado.map((r)=>[r.estado,String(r.total),String(r.vencidas),String(r.vence_hoy),String(r.por_vencer),String(r.sin_fecha)]);
  const doc={pageSize:'A4',pageOrientation:'landscape',pageMargins:[28,30,28,30],defaultStyle:{fontSize:9},content:[
    {text:'Informe diario de notas de venta',fontSize:18,bold:true,color:'#ea580c'},
    {text:`Fecha: ${report.fecha} · Hora Chile · Generado: ${new Date(report.generado_en).toLocaleString('es-CL',{timeZone:'America/Santiago'})}`,margin:[0,4,0,10]},
    {text:`Estado actual: En Proceso ${report.en_proceso} · Shipping ${report.shipping}\nHoy: ingresaron a En Proceso ${report.nv_ingresaron_proceso} (${report.nuevas_en_proceso} nuevas) · N.V. que pasaron a Shipping ${report.nv_a_shipping} (${report.movimientos_a_shipping} movimientos)\nAlertas de activas: vencidas ${report.vencidas} · vencen hoy ${report.vence_hoy} · por vencer ${report.por_vencer} · sin fecha ${report.sin_fecha}`,margin:[0,0,0,6]},
    {text:`Alertas respecto de la fecha de compromiso; próximos ${report.dias_alerta} días calendario. No se descuentan pausas de Shipping. Los totales actuales no son un cierre histórico. El registro depende de la bitácora y de las N.V. visibles por permisos.`,fontSize:8,color:'#475569',margin:[0,0,0,10]},
    {text:'Alertas por estado',bold:true,fontSize:11},table(['Estado','Total','Vencidas','Vencen hoy','Por vencer','Sin fecha'],alerts),
    {text:'N.V. actuales en proceso o shipping',bold:true,fontSize:11},table(['N.V.','Canal','Cliente','Estado','Compromiso','Alerta'],active),
    {text:'Eventos registrados hoy',bold:true,fontSize:11},table(['N.V.','Canal','Evento','Hora Chile'],events)
  ]};
  return downloadPdfDocument(pdf.createPdf(doc),`Informe_diario_NV_${report.fecha}.pdf`,{label:'Informe diario N.V.'});
}
