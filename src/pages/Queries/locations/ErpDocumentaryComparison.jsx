import { useState } from 'react';
import { supabase } from '../../../supabase';
import { fetchLotesSeries } from '../../../services/calidadService';

const key = (value) => String(value || '').trim().toUpperCase();
export default function ErpDocumentaryComparison({ inventory, inventoryLoaded }) {
  const [sku, setSku] = useState(''); const [result, setResult] = useState(null); const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const search = async (event) => {
    event.preventDefault(); const code = key(sku); if (!code || code.length > 100) return;
    setBusy(true); setError(''); setResult(null);
    try {
      const [stock, lots, loads] = await Promise.allSettled([
        supabase.from('tms_inventario_general').select('bodega,codigo_producto,producto,disponible,stock_total').eq('codigo_producto',code).limit(300),
        fetchLotesSeries(code),
        supabase.from('tms_historial_cargas').select('id,tabla_destino,fecha_carga,usuario_nombre,modulo').in('tabla_destino',['tms_inventario_general','tms_partidas','tms_series']).order('fecha_carga',{ ascending:false }).limit(80)
      ]);
      const stockResult = stock.status === 'fulfilled' && !stock.value.error ? stock.value.data || [] : null;
      const lotResult = lots.status === 'fulfilled' ? lots.value : null;
      const loadResult = loads.status === 'fulfilled' && !loads.value.error ? loads.value.data || [] : null;
      const local = inventoryLoaded ? Object.entries(inventory).flatMap(([location, items]) => items.filter((item) => key(item.codigo) === code).map((item) => ({ location, partida: item.partida, serie: item.serie }))) : null;
      setResult({ code, stock: stockResult, lots: lotResult, loads: loadResult, local, timestamp: new Date().toISOString() });
    } catch (err) { setError(err?.message || 'No se pudo consultar la información documental.'); }
    finally { setBusy(false); }
  };
  return <section className="space-y-3 rounded-xl border border-sky-200 bg-white p-4"><h3 className="font-bold">Comparación documental con informes ERP</h3><p className="text-xs text-slate-600">Consulta las cargas existentes de CCO; no consulta Softland en vivo ni modifica inventario. El historial indica la última carga global por tabla, no demuestra que cada fila provenga de esa carga ni que el archivo esté completo. La ausencia de coincidencias no confirma faltantes.</p><form onSubmit={search} className="flex gap-2"><input required maxLength={100} aria-label="SKU exacto para comparación ERP" value={sku} onChange={(event) => setSku(event.target.value)} className="min-w-0 flex-1 rounded-lg border px-3 py-2 text-sm" placeholder="SKU exacto"/><button disabled={busy} className="rounded-lg bg-slate-900 px-3 py-2 text-xs font-bold text-white disabled:opacity-50">{busy ? 'Consultando…' : 'Comparar'}</button></form>{error && <p role="alert" className="text-sm text-red-700">{error}</p>}{result && <div className="space-y-2 text-sm"><p className="font-bold">{result.code} · comparación NO CONCLUYENTE</p><p className="text-xs text-slate-600">Fuente: tms_inventario_general y calidad_lotes_series (tms_partidas / tms_series). Consultado: {new Date(result.timestamp).toLocaleString('es-CL')}. Las ubicaciones sugeridas por el helper son referencias CCO, no una ubicación ERP certificada.</p><p className="text-xs text-slate-600">Cargas globales: {!result.loads ? 'SIN ACCESO AL HISTORIAL' : ['tms_inventario_general','tms_partidas','tms_series'].map((table) => { const row = result.loads.find((item) => item.tabla_destino === table); return `${table}: ${row ? `${new Date(row.fecha_carga).toLocaleString('es-CL')} · carga ${row.id ?? 'sin identificador visible'}` : 'SIN INFORMACIÓN'}`; }).join(' | ')}</p><p className="font-bold text-xs">Consolidado por bodega (máximo 300)</p>{result.stock === null ? <p className="text-xs text-red-700">Fuente de consolidado no disponible o sin permiso.</p> : result.stock.length === 0 ? <p className="text-xs">Sin registros visibles; no demuestra saldo cero.</p> : result.stock.map((row,index) => <p key={`${row.bodega}:${index}`} className="text-xs">{row.bodega || 'Bodega sin informar'} · {row.producto || 'Descripción no informada'} · total informado: {row.stock_total ?? 'SIN INFORMACIÓN'} · disponible informado: {row.disponible ?? 'SIN INFORMACIÓN'}</p>)}<p className="font-bold text-xs">Partidas y series informadas (máximo 300)</p>{result.lots === null ? <p className="text-xs text-red-700">Fuente de lotes y series no disponible o sin permiso.</p> : result.lots.length === 0 ? <p className="text-xs">Sin coincidencias visibles; no demuestra ausencia física.</p> : result.lots.map((row,index) => { const matches = result.local?.filter((item) => key(row.tipo === 'P' ? item.partida : item.serie) === key(row.valor)); return <p key={`${row.tipo}:${row.valor}:${index}`} className="text-xs">{row.tipo === 'P' ? 'Partida' : 'Serie'} {row.valor} · vencimiento {row.venc || 'SIN INFORMACIÓN'} · registro CCO: {matches ? matches.length ? matches.map((item) => item.location).join(', ') : 'SIN COINCIDENCIA EN CARGA' : 'NO DISPONIBLE'} · comparación NO CONCLUYENTE</p>; })}</div>}</section>;
}
