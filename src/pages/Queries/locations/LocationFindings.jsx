import { useCallback, useEffect, useState } from 'react';
import { fetchLocationCatalog, fetchFindingPage, OBSERVATION_PAGE_SIZE } from './locationReadService';
import LocationEvidenceFiles from './LocationEvidenceFiles';
import FindingResponsibility from './FindingResponsibility';
import LocationRuleSchedule from './LocationRuleSchedule';
import { executeLocationCommand } from './locationCommandQueue';

const emptyFinding = { ubicacion_id: '', codigo_sku: '', tipo: 'UBICACION', severidad: 'MEDIA', descripcion: '' };
const emptyFilters = { ubicacion_id: '', codigo_sku: '', tipo: '', severidad: '', estado: '' };

export default function LocationFindings({ initialSignal, onSignalConsumed }) {
  const [catalog, setCatalog] = useState([]);
  const [findings, setFindings] = useState([]);
  const [selected, setSelected] = useState(null);
  const [events, setEvents] = useState(null);
  const [finding, setFinding] = useState(emptyFinding);
  const [action, setAction] = useState('EN_REVISION');
  const [detail, setDetail] = useState('');
  const [filters, setFilters] = useState(emptyFilters);
  const [appliedFilters, setAppliedFilters] = useState(emptyFilters);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [available, setAvailable] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [refreshEvents, setRefreshEvents] = useState(0);
  const [moreFindings, setMoreFindings] = useState(false);
  const [moreEvents, setMoreEvents] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [pendingAction, setPendingAction] = useState(null);
  const [pendingFinding, setPendingFinding] = useState(null);
  const [ruleDays, setRuleDays] = useState('');
  const [pendingEvaluation, setPendingEvaluation] = useState(null);
  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [locations, result] = await Promise.all([fetchLocationCatalog(), fetchFindingPage({ filters: appliedFilters })]);
      setCatalog(locations); setFindings(result); setMoreFindings(result.length === OBSERVATION_PAGE_SIZE); setAvailable(true); setError('');
    } catch (err) { setAvailable(false); setError(`No se pudieron consultar hallazgos. La función requiere la migración propuesta y los permisos correspondientes. ${err?.message || ''}`); }
    finally { setLoading(false); }
  }, [appliedFilters]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (!initialSignal || !available) return;
    const matches = catalog.filter((row) => String(row.ubicacion || '').trim().toUpperCase() === String(initialSignal.location || '').trim().toUpperCase());
    const source = initialSignal.sourceAt ? new Date(initialSignal.sourceAt).toLocaleString('es-CL', { timeZone: 'America/Santiago' }) : 'fecha no disponible';
    setFinding({ ubicacion_id: matches.length === 1 ? matches[0].id : '', codigo_sku: initialSignal.sku || '', tipo: initialSignal.kind || 'UBICACION', severidad: 'MEDIA', descripcion: `Señal para revisión: ${initialSignal.type}. Ubicación(es): ${initialSignal.location}. ${initialSignal.detail} Registros CCO consultados: ${source}.` });
    setMessage('Formulario preparado a partir de una señal. Revisa los datos y la severidad; todavía no se ha registrado el hallazgo.');
    onSignalConsumed?.();
  }, [initialSignal, available, catalog, onSignalConsumed]);
  useEffect(() => {
    let alive = true;
    setEvents(null); setMoreEvents(false);
    if (!selected) return () => { alive = false; };
    fetchFindingPage({ findingId: selected.id })
      .then((data) => { if (alive) { setEvents(data); setMoreEvents(data.length === OBSERVATION_PAGE_SIZE); } })
      .catch((err) => { if (alive) setError(err?.message || 'No se pudo cargar el seguimiento.'); });
    return () => { alive = false; };
  }, [selected, refreshEvents]);
  const loadMore = async (scope) => {
    const current = scope === 'events' ? events : findings;
    if (!current?.length || loadingMore || (scope === 'events' && !selected)) return;
    setLoadingMore(true); setError('');
    try {
      const page = await fetchFindingPage({ findingId: scope === 'events' ? selected.id : undefined, cursor: current[current.length - 1], filters: appliedFilters });
      const append = (previous) => [...previous, ...page.filter((item) => !previous.some((row) => row.id === item.id))];
      if (scope === 'events') { setEvents(append); setMoreEvents(page.length === OBSERVATION_PAGE_SIZE); }
      else { setFindings(append); setMoreFindings(page.length === OBSERVATION_PAGE_SIZE); }
    } catch (err) { setError(err?.message || 'No se pudo cargar la página anterior.'); }
    finally { setLoadingMore(false); }
  };
  const create = async (event) => {
    event.preventDefault(); if (loadingMore || saving || pendingAction) return;
    setSaving(true); setMessage(''); setError('');
    try {
      let command = pendingFinding;
      if (!command) {
        if (!globalThis.crypto?.randomUUID) throw new Error('El dispositivo no permite generar un identificador seguro.');
        const payload = { ...finding, ubicacion_id: finding.ubicacion_id || null, codigo_sku: finding.codigo_sku.trim().toUpperCase() || null, descripcion: finding.descripcion.trim() };
        if (!payload.descripcion) throw new Error('Describe el hallazgo.');
        command = { p_datos: payload, p_request_id: globalThis.crypto.randomUUID() };
        setPendingFinding(command);
      }
      await executeLocationCommand('ubicaciones_crear_hallazgo', command);
      setPendingFinding(null); setFinding(emptyFinding); await load(); setMessage('Hallazgo documentado. No se modificó inventario.');
    } catch (err) { if (['22023','23505','42501','P0002','23503'].includes(err?.code)) setPendingFinding(null); setError(`${err?.message || 'No se pudo confirmar el hallazgo.'} Puedes reintentar la misma operación o revisarla en Sincronización.`); }
    finally { setSaving(false); }
  };
  const addEvent = async (event) => {
    event.preventDefault(); if (!selected) return;
    setSaving(true); setMessage(''); setError('');
    let attempted = false;
    try {
      let command = pendingAction;
      if (!command) {
        if (!globalThis.crypto?.randomUUID) throw new Error('El dispositivo no permite generar un identificador seguro.');
        if (!detail.trim()) throw new Error('Agrega el detalle del seguimiento.');
        command = { p_hallazgo_id: selected.id, p_base_evento_id: events?.[0]?.id || null, p_accion: action, p_detalle: detail.trim(), p_request_id: globalThis.crypto.randomUUID() };
        setPendingAction(command);
      }
      attempted = true;
      await executeLocationCommand('ubicaciones_seguir_hallazgo', command);
      setPendingAction(null); setDetail(''); setRefreshEvents((value) => value + 1); await load(); setMessage('Seguimiento documentado. No se modificó inventario.');
    } catch (err) {
      if (err?.code === '40001') { setPendingAction(null); setRefreshEvents((value) => value + 1); await load(); setError('El hallazgo cambió. Revisa el seguimiento actualizado antes de decidir.'); }
      else if (['22023', '23505', '42501', 'P0002'].includes(err?.code)) { setPendingAction(null); setError(`Seguimiento rechazado. ${err?.message || ''}`); }
      else setError(attempted ? `Resultado no confirmado. Conserva la vista y reintenta el mismo registro. ${err?.message || ''}` : (err?.message || 'No se pudo preparar el seguimiento.'));
    }
    finally { setSaving(false); }
  };
  const evaluateRules = async (event) => {
    event.preventDefault(); setSaving(true); setError(''); setMessage('');
    try {
      let command = pendingEvaluation;
      if (!command) {
        if (ruleDays === '' || !Number.isInteger(Number(ruleDays)) || Number(ruleDays) < 0 || Number(ruleDays) > 3650) throw new Error('Ingresa un plazo entre 0 y 3650 días.');
        if (!globalThis.crypto?.randomUUID) throw new Error('El dispositivo no permite generar un identificador seguro.');
        command = { p_max_dias: Number(ruleDays), p_request_id: globalThis.crypto.randomUUID() }; setPendingEvaluation(command);
      }
      const result = await executeLocationCommand('ubicaciones_evaluar_reglas', command);
      setPendingEvaluation(null); await load(); setMessage(`Evaluación: ${result.creados} hallazgos creados. ${result.limite_alcanzado ? 'Hay más resultados; ejecuta otra evaluación.' : 'Sin más candidatos visibles en estas reglas.'}`);
    } catch (err) { if (['22023','42501'].includes(err?.code)) setPendingEvaluation(null); setError(`${err?.message || 'Resultado no confirmado.'} Reintenta la misma operación o revisa Sincronización.`); }
    finally { setSaving(false); }
  };
  const input = 'mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal';
  return <section className="mx-auto max-w-5xl space-y-4 px-4 pb-8"><h2 className="text-xl font-black text-slate-900">Hallazgos de Ubicaciones</h2><p className="rounded-xl bg-sky-50 p-4 text-sm text-sky-900">Registro documental manual para investigar diferencias. No crea alertas automáticas ni modifica cantidades, stock o ERP. Las señales detectadas deben revisarse antes de registrar un hallazgo.</p>
    {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}{message && <p role="status" className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-700">{message}</p>}
    {loading ? <p className="text-sm text-slate-500">Cargando…</p> : available && <>
      <LocationRuleSchedule />
      <form onSubmit={evaluateRules} className="space-y-3 rounded-xl border border-violet-200 bg-white p-4"><h3 className="font-bold">Evaluar reglas documentales</h3><p className="text-xs text-slate-600">Detecta señales de series y partidas, ubicaciones sin coincidencia o inactivas, fechas vencidas y capacidad inconsistente o caducada; opcionalmente revisa la vigencia de verificaciones. Crea hasta 200 hallazgos pendientes por evaluación y emite eventos al motor existente; las notificaciones dependen de sus reglas activas. No corrige inventario. El plazo es una decisión del operador; 0 desactiva verificación vencida y comparación ERP.</p><label className="block text-xs font-bold">Días máximos sin verificación (0–3650)<input type="number" min="0" max="3650" step="1" required disabled={saving || Boolean(pendingEvaluation)} value={ruleDays} onChange={(event) => setRuleDays(event.target.value)} className={input} /></label><button disabled={saving} className="rounded-lg bg-violet-800 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">{pendingEvaluation ? 'Reintentar evaluación' : 'Evaluar y registrar hallazgos'}</button></form>
      <form onSubmit={create} className="space-y-3 rounded-xl border border-slate-200 bg-white p-4"><h3 className="font-bold">Registrar hallazgo</h3><fieldset disabled={saving || Boolean(pendingFinding)}><div className="grid gap-3 sm:grid-cols-2"><label className="text-xs font-bold">Ubicación (opcional)<select value={finding.ubicacion_id} onChange={(event) => setFinding({ ...finding, ubicacion_id: event.target.value })} className={input}><option value="">Sin ubicación identificada</option>{catalog.map((row) => <option key={row.id} value={row.id}>{row.ubicacion}{row.activo ? '' : ' · desactivada'}</option>)}</select></label><label className="text-xs font-bold">SKU (opcional)<input maxLength={100} value={finding.codigo_sku} onChange={(event) => setFinding({ ...finding, codigo_sku: event.target.value })} className={input} /></label><label className="text-xs font-bold">Tipo<select value={finding.tipo} onChange={(event) => setFinding({ ...finding, tipo: event.target.value })} className={input}><option value="UBICACION">Ubicación</option><option value="TRAZABILIDAD">Trazabilidad</option><option value="CONDICION_FISICA">Condición física</option><option value="OTRO">Otro</option></select></label><label className="text-xs font-bold">Severidad declarada<select value={finding.severidad} onChange={(event) => setFinding({ ...finding, severidad: event.target.value })} className={input}><option>BAJA</option><option>MEDIA</option><option>ALTA</option></select></label></div><label className="block text-xs font-bold">Descripción y evidencia disponible<textarea required maxLength={2000} value={finding.descripcion} onChange={(event) => setFinding({ ...finding, descripcion: event.target.value })} className={input} /></label></fieldset>{pendingFinding && <p className="text-xs text-amber-800">Resultado pendiente: reintentar conserva el identificador.</p>}<button disabled={saving} className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">{pendingFinding ? 'Reintentar alta' : 'Registrar'}</button></form>
      <div className="rounded-xl border border-slate-200 bg-white p-4"><h3 className="font-bold">Hallazgos registrados</h3><p className="mt-1 text-xs text-slate-500">Filtros aplicados en el servidor sobre registros visibles. El estado es el último documentado; acciones simultáneas requieren revisión humana.</p><form onSubmit={(event) => { event.preventDefault(); setSelected(null); setAppliedFilters({ ...filters }); }} className="mt-3 grid gap-2 sm:grid-cols-2"><label className="text-xs font-bold">Ubicación<select value={filters.ubicacion_id} onChange={(event) => setFilters({ ...filters, ubicacion_id: event.target.value })} className={input}><option value="">Todas</option>{catalog.map((row) => <option key={row.id} value={row.id}>{row.ubicacion}</option>)}</select></label><label className="text-xs font-bold">SKU exacto<input maxLength={100} value={filters.codigo_sku} onChange={(event) => setFilters({ ...filters, codigo_sku: event.target.value })} className={input} /></label><label className="text-xs font-bold">Tipo<select value={filters.tipo} onChange={(event) => setFilters({ ...filters, tipo: event.target.value })} className={input}><option value="">Todos</option><option value="UBICACION">Ubicación</option><option value="TRAZABILIDAD">Trazabilidad</option><option value="CONDICION_FISICA">Condición física</option><option value="OTRO">Otro</option></select></label><label className="text-xs font-bold">Severidad<select value={filters.severidad} onChange={(event) => setFilters({ ...filters, severidad: event.target.value })} className={input}><option value="">Todas</option><option>BAJA</option><option>MEDIA</option><option>ALTA</option></select></label><label className="text-xs font-bold">Último estado documentado<select value={filters.estado} onChange={(event) => setFilters({ ...filters, estado: event.target.value })} className={input}><option value="">Todos</option><option value="PENDIENTES">Sin resolución documentada</option><option value="ABIERTO">Abierto</option><option value="EN_REVISION">En revisión</option><option value="REABIERTO">Reabierto</option><option value="RESUELTO">Resuelto</option></select></label><button disabled={saving || loadingMore} className="self-end rounded-lg bg-slate-900 px-3 py-2 text-sm font-bold text-white disabled:opacity-50">Aplicar filtros</button></form><div className="mt-3 space-y-2">{findings.map((row) => <button type="button" key={row.id} disabled={saving || loadingMore || Boolean(pendingAction)} onClick={() => { setSelected(row); setDetail(''); setError(''); setMessage(''); }} className="block w-full rounded-lg border border-slate-200 p-3 text-left text-sm hover:bg-orange-50"><strong>{row.wms_ubicaciones_maestras?.ubicacion || 'Sin ubicación'} · {row.tipo.replaceAll('_', ' ')} · {row.severidad}</strong><span className="mt-1 block text-slate-600">{row.descripcion}</span><span className="mt-1 block text-xs text-slate-500">Último estado documentado: {row.ultimo_estado_documentado.replaceAll('_', ' ')}{row.regla_clave ? ` · Señal: ${(row.estado_observacion || 'SIN INFORMACIÓN').replaceAll('_', ' ')} · Detecciones: ${row.detecciones ?? 'SIN INFORMACIÓN'}. No observada no implica resolución física.` : ''}</span></button>)}</div>{findings.length === 0 && <p className="mt-3 text-sm text-slate-500">Sin hallazgos visibles con estos filtros.</p>}{moreFindings && <button type="button" disabled={loadingMore || saving} onClick={() => loadMore('findings')} className="mt-3 text-sm font-bold text-orange-700 disabled:opacity-50">{loadingMore ? 'Cargando…' : 'Cargar hallazgos anteriores'}</button>}</div>
      {selected && <div className="space-y-3 rounded-xl border border-orange-200 bg-white p-4"><div className="flex items-start justify-between gap-3"><div><h3 className="font-bold">Seguimiento</h3><p className="text-sm text-slate-600">{selected.descripcion}</p><p className="text-xs text-slate-500">Creado: {new Date(selected.creado_en).toLocaleString('es-CL')} · Autor: {selected.creado_por || 'Sistema de Ubicaciones'}</p></div><button type="button" disabled={saving || loadingMore || Boolean(pendingAction)} onClick={() => setSelected(null)} className="text-sm text-slate-500">Cerrar</button></div><FindingResponsibility key={`responsible:${selected.id}`} findingId={selected.id} /><LocationEvidenceFiles key={selected.id} findingId={selected.id} /><form onSubmit={addEvent} className="space-y-3"><fieldset disabled={saving || Boolean(pendingAction)} className="space-y-3 disabled:opacity-60"><label className="block text-xs font-bold">Acción documentada<select value={action} onChange={(event) => setAction(event.target.value)} className={input}><option value="EN_REVISION">En revisión</option><option value="RESUELTO">Resuelto</option><option value="REABIERTO">Reabierto</option><option value="NOTA">Nota</option></select></label><label className="block text-xs font-bold">Detalle de revisión o resolución<textarea required maxLength={2000} value={detail} onChange={(event) => setDetail(event.target.value)} className={input} /></label></fieldset>{pendingAction && <p className="rounded-lg bg-amber-50 p-3 text-xs text-amber-900">Resultado pendiente de confirmar. Reintenta con el mismo identificador mientras permanezcas aquí; revisa el historial antes de salir.</p>}<button disabled={saving || loadingMore || !events} className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">{pendingAction ? 'Reintentar seguimiento' : 'Agregar seguimiento'}</button></form><h4 className="font-bold">Historial registrado</h4><p className="text-xs text-slate-500">Cada acción se conserva; las entradas simultáneas requieren revisión humana.</p>{events === null ? <p className="text-sm text-slate-500">Consultando historial…</p> : events.length === 0 ? <p className="text-sm text-slate-500">Sin seguimientos registrados.</p> : events.map((row) => <article key={row.id} className="rounded-lg bg-slate-50 p-3 text-sm"><strong>{row.accion.replaceAll('_', ' ')}</strong><p className="text-slate-600">{row.detalle}</p><p className="text-xs text-slate-500">{new Date(row.creado_en).toLocaleString('es-CL')} · Usuario: {row.creado_por}</p></article>)}{moreEvents && <button type="button" disabled={loadingMore || saving} onClick={() => loadMore('events')} className="text-sm font-bold text-orange-700 disabled:opacity-50">{loadingMore ? 'Cargando…' : 'Cargar seguimientos anteriores'}</button>}</div>}
    </>}
  </section>;
}
