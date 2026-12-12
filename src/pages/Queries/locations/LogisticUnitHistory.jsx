import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '../../../supabase';
import LocationQr from './LocationQr';
import { fetchObservationPage, OBSERVATION_PAGE_SIZE } from './locationReadService';
import UnitContentHistory from './UnitContentHistory';
import UnitStateManager from './UnitStateManager';

// La bitácora contiene observaciones declaradas: no se infiere contenido ni posición actuales.
export default function LogisticUnitHistory({ initialCode = '' }) {
  const [code, setCode] = useState(initialCode);
  const [unit, setUnit] = useState(null);
  const [events, setEvents] = useState([]);
  const [error, setError] = useState('');
  const [searched, setSearched] = useState(false);
  const [loading, setLoading] = useState(false);
  const [more, setMore] = useState(false);
  const request = useRef(0);
  const search = useCallback(async (value) => {
    const normalized = String(value || '').trim().toUpperCase();
    const id = ++request.current;
    setError(''); setUnit(null); setEvents([]); setSearched(false); setMore(false);
    if (!normalized || normalized.length > 100) { setError('Ingresa un código de unidad de hasta 100 caracteres.'); return; }
    setLoading(true);
    try {
      const result = await supabase.from('wms_unidades_logisticas_registro').select('id,codigo,tipo,creado_en,creado_por').eq('codigo', normalized).maybeSingle();
      if (result.error) throw result.error;
      if (!result.data) { if (id === request.current) setSearched(true); return; }
      const history = await fetchObservationPage({ unitId: result.data.id });
      if (id === request.current) { setUnit(result.data); setEvents(history); setMore(history.length === OBSERVATION_PAGE_SIZE); setSearched(true); }
    } catch (err) {
      if (id === request.current) setError(`No fue posible consultar la unidad. La funcionalidad requiere la migración y los permisos correspondientes. ${err?.message || ''}`);
    } finally { if (id === request.current) setLoading(false); }
  }, []);
  const loadMore = async () => {
    if (!unit || !events.length || loading) return;
    const current = ++request.current;
    setLoading(true); setError('');
    try {
      const page = await fetchObservationPage({ unitId: unit.id, cursor: events[events.length - 1] });
      if (current === request.current) {
        setEvents((previous) => [...previous, ...page.filter((item) => !previous.some((row) => row.id === item.id))]);
        setMore(page.length === OBSERVATION_PAGE_SIZE);
      }
    } catch (err) { if (current === request.current) setError(err?.message || 'No se pudo cargar el historial anterior.'); }
    finally { if (current === request.current) setLoading(false); }
  };
  useEffect(() => { if (initialCode) { setCode(initialCode); search(initialCode); } return () => { request.current += 1; }; }, [initialCode, search]);
  return <section className="mx-auto max-w-4xl space-y-4 px-4 pb-8"><h2 className="text-xl font-black text-slate-900">Historial de unidad logística</h2>
    <p className="rounded-xl bg-sky-50 p-4 text-sm text-sky-900">Consulta de observaciones declaradas. El historial no determina automáticamente la ubicación ni el contenido actual de la unidad y no modifica inventario o ERP.</p>
    <form onSubmit={(event) => { event.preventDefault(); search(code); }} className="flex flex-wrap gap-2"><input value={code} onChange={(event) => setCode(event.target.value)} maxLength={100} required aria-label="Código exacto de unidad logística" placeholder="Código de pallet, caja o contenedor" className="min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-2" /><button disabled={loading} className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">{loading ? 'Consultando…' : 'Consultar'}</button></form>
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}{searched && !unit && <p className="text-sm text-slate-600">No se encontró una unidad con ese código exacto.</p>}
    {unit && <><div className="rounded-xl border border-slate-200 bg-white p-4"><h3 className="font-bold">{unit.codigo} · {unit.tipo}</h3><p className="mt-1 text-xs text-slate-500">Declarada: {new Date(unit.creado_en).toLocaleString('es-CL')} · Usuario: {unit.creado_por}</p><LocationQr location={unit.codigo} parameter="unidad" /></div><h3 className="font-bold text-slate-800">Observaciones registradas</h3><p className="text-xs text-slate-500">Historial paginado de observaciones. Una observación posterior no corrige ni elimina las anteriores.</p>{events.length === 0 && <p className="text-sm text-slate-600">No hay observaciones registradas para esta unidad.</p>}{events.map((row) => <article key={row.id} className="rounded-xl border border-slate-200 bg-white p-4 text-sm"><strong>{row.wms_ubicaciones_maestras?.ubicacion || 'Ubicación sin información'} · {row.estado.replaceAll('_', ' ')}</strong><p className="mt-1 text-slate-700">{row.observacion}</p><p className="mt-1 text-slate-600">SKU: {row.codigo_sku || 'SIN INFORMACIÓN'} · Partida: {row.partida || 'SIN INFORMACIÓN'} · Serie: {row.serie || 'SIN INFORMACIÓN'}</p><p className="mt-1 text-xs text-slate-500">{new Date(row.creado_en).toLocaleString('es-CL')} · Usuario: {row.creado_por}</p></article>)}{more && <button type="button" disabled={loading} onClick={loadMore} className="text-sm font-bold text-orange-700 disabled:opacity-50">{loading ? 'Cargando…' : 'Ver observaciones anteriores'}</button>}</>}
    {unit && <UnitContentHistory key={unit.id} unitId={unit.id} unitCode={unit.codigo} />}
    {unit && <UnitStateManager key={`state:${unit.id}`} unitId={unit.id} unitCode={unit.codigo} />}
  </section>;
}
