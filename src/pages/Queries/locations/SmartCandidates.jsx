import { supabase } from '../../../supabase';
import { useEffect, useMemo, useRef, useState } from 'react';
import { fetchCurrentCapacities } from './locationReadService';
import { fetchDeclaredGeometry } from './geometryService';
import { calculateCapacity, orientationOptions } from './capacityMath';

const normalized = (value) => String(value || '').trim().toUpperCase();
const initial = { productLength: '', productWidth: '', productHeight: '', quantity: '', clearance: '0', weight: '', zone: '', originX: '', originY: '' };

export default function SmartCandidates({ sku, catalog, inventory, inventoryLoaded, rotation, productDimensions, onConsult }) {
  const [values, setValues] = useState(initial); const [allowed, setAllowed] = useState(['LAH']);
  const [preferAbs, setPreferAbs] = useState(false); const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false); const [error, setError] = useState(''); const [limit, setLimit] = useState(20);
  const controller = useRef(null); const seq = useRef(0);
  useEffect(() => () => { seq.current += 1; controller.current?.abort(); }, []);
  useEffect(() => { if (!productDimensions) return; seq.current += 1; controller.current?.abort(); setLoading(false); setData(null); setValues((previous) => ({ ...previous, productLength: productDimensions.productLength, productWidth: productDimensions.productWidth, productHeight: productDimensions.productHeight })); }, [productDimensions]);
  const submit = async (event) => {
    event.preventDefault(); setError(''); setData(null); setLimit(20);
    const required = ['productLength','productWidth','productHeight','quantity'];
    if (required.some((field) => !Number.isFinite(Number(values[field])) || Number(values[field]) <= 0 || Number(values[field]) > 1000000) || !Number.isSafeInteger(Number(values.quantity)) || values.clearance === '' || !Number.isFinite(Number(values.clearance)) || Number(values.clearance) < 0 || Number(values.clearance) > 1000000 || !allowed.length || (values.weight !== '' && (!Number.isFinite(Number(values.weight)) || Number(values.weight) <= 0 || Number(values.weight) > 1000000))) { setError('Completa medidas, cantidad y orientaciones válidas; el peso, si se informa, debe ser positivo.'); return; }
    const hasOrigin = Boolean(values.zone || values.originX !== '' || values.originY !== '');
    if (hasOrigin && (!values.zone.trim() || values.zone.trim().length > 100 || values.originX === '' || values.originY === '' || !Number.isFinite(Number(values.originX)) || !Number.isFinite(Number(values.originY)) || Math.abs(Number(values.originX)) > 1000000 || Math.abs(Number(values.originY)) > 1000000)) { setError('Para comparar proximidad ingresa zona y ambas coordenadas válidas.'); return; }
    const request = ++seq.current; controller.current?.abort(); controller.current = new AbortController(); const signal = controller.current.signal;
    setLoading(true);
    try {
      const queries = [fetchCurrentCapacities({ signal }), fetchDeclaredGeometry({ signal }), supabase.from('wms_ubicacion_reglas_operacionales_actual').select('clase,clave,datos,creado_en').eq('clase','COMPATIBILIDAD').eq('datos->>sku',sku).limit(1000).abortSignal(signal), rotation?.abs_categoria ? supabase.from('wms_ubicacion_reglas_operacionales_actual').select('clase,clave,datos,creado_en').eq('clase','PREFERENCIA_ABS').eq('clave',rotation.abs_categoria).maybeSingle().abortSignal(signal) : Promise.resolve({ data: null, error: null }), supabase.from('wms_ubicacion_reglas_operacionales_actual').select('clase,clave,datos').in('clase',['CATEGORIA_SKU','INCOMPATIBILIDAD_CATEGORIAS','CONDICIONES_SKU','CONDICIONES_UBICACION']).limit(1000).abortSignal(signal)];
      const [capacities, geometries, rules, preference, categories] = await Promise.allSettled(queries);
      if (request !== seq.current) return;
      if (capacities.status === 'rejected') throw capacities.reason;
      const compatResult = rules.status === 'fulfilled' ? rules.value : { error: rules.reason };
      const absResult = preference.status === 'fulfilled' ? preference.value : { error: preference.reason };
      const categoryResult = categories.status === 'fulfilled' ? categories.value : { error: categories.reason };
      setData({ categoryRules: categoryResult.error ? [] : categoryResult.data || [], categoriesAvailable: !categoryResult.error && (categoryResult.data || []).length < 1000, capacities: capacities.value, geometries: geometries.status === 'fulfilled' ? geometries.value : [], geometryAvailable: geometries.status === 'fulfilled', rules: compatResult.error ? [] : compatResult.data || [], rulesAvailable: !compatResult.error && (compatResult.data || []).length < 1000, preference: absResult.error ? null : absResult.data, preferenceAvailable: !absResult.error, hasOrigin, evaluatedAt: new Date().toISOString() });
    } catch (err) { if (request === seq.current) setError(`No se pudieron consultar capacidades declaradas. Requiere migraciones y permisos. ${err?.message || ''}`); }
    finally { if (request === seq.current) setLoading(false); }
  };
  const evaluation = useMemo(() => {
    if (!data) return { candidates: [], excluded: [] };
    const locations = new Map(catalog.map((row) => [row.id, row]));
    const geometries = new Map(data.geometries.map((row) => [row.ubicacion_id, row]));
    const inventoryMap = new Map(Object.entries(inventory).map(([location, rows]) => [normalized(location), rows]));
    const rows = []; const excluded = [];
    for (const capacity of data.capacities) {
      const location = locations.get(capacity.ubicacion_id);
      if (!location) continue;
      if (!location.activo || location.tipo_uso !== 'GENERAL') { excluded.push({ location, reason: 'Posición inactiva, especial o uso no definido' }); continue; }
      const estimate = calculateCapacity({ ...values, locationLength: capacity.largo_libre_cm, locationWidth: capacity.ancho_libre_cm, locationHeight: capacity.alto_libre_cm }, allowed);
      if (!estimate || estimate.geometric < Number(values.quantity)) { excluded.push({ location, reason: 'La geometría declarada no alcanza para la cantidad simulada' }); continue; }
      const weightKnown = values.weight !== '' && capacity.peso_libre_kg != null && Number(capacity.peso_libre_kg) > 0;
      const neededWeight = values.weight !== '' ? Number(values.weight) * Number(values.quantity) : null;
      if (weightKnown && neededWeight > Number(capacity.peso_libre_kg)) { excluded.push({ location, reason: 'El peso supera el margen declarado' }); continue; }
      const sameSku = (inventoryMap.get(normalized(location.ubicacion)) || []).some((row) => normalized(row.codigo) === normalized(sku));
      const geometry = geometries.get(location.id);
      const rule = data.rules.find((entry) => entry.datos?.ubicacion_id === location.id && entry.datos?.activo);
      const existing = inventoryMap.get(normalized(location.ubicacion)) || [];
      if (rule?.datos?.decision === 'NO_PERMITIDO') { excluded.push({ location, reason: 'Regla documental prohíbe el SKU en esta posición' }); continue; }
      if (rule?.datos?.mezcla_sku === 'PROHIBIDA' && existing.some((item) => normalized(item.codigo) && normalized(item.codigo) !== normalized(sku))) { excluded.push({ location, reason: 'Regla prohíbe mezcla y hay otro SKU en los registros CCO cargados' }); continue; }
      const targetCategory = data.categoryRules.find((entry) => entry.clase === 'CATEGORIA_SKU' && entry.clave === normalized(sku) && entry.datos?.activo)?.datos?.categoria;
      const otherCodes = [...new Set(existing.map((item) => normalized(item.codigo)).filter((code) => code && code !== normalized(sku)))];
      let categoryUnknown = !data.categoriesAvailable || !targetCategory;
      let categoryConflict = null;
      for (const code of otherCodes) {
        const otherCategory = data.categoryRules.find((entry) => entry.clase === 'CATEGORIA_SKU' && entry.clave === code && entry.datos?.activo)?.datos?.categoria;
        if (!otherCategory || !targetCategory) { categoryUnknown = true; continue; }
        const pair = [normalized(targetCategory), normalized(otherCategory)].sort().join(':');
        const matrix = data.categoryRules.find((entry) => entry.clase === 'INCOMPATIBILIDAD_CATEGORIAS' && entry.clave === pair && entry.datos?.activo);
        if (matrix?.datos?.decision === 'NO_PERMITIDO') { categoryConflict = pair; break; }
        if (matrix?.datos?.decision !== 'PERMITIDO') categoryUnknown = true;
      }
      if (categoryConflict) { excluded.push({ location, reason: `Mezcla de categorías prohibida (${categoryConflict}) según registros CCO` }); continue; }
      const requirements = data.categoryRules.find((entry) => entry.clase === 'CONDICIONES_SKU' && entry.clave === normalized(sku) && entry.datos?.activo)?.datos;
      const capabilities = data.categoryRules.find((entry) => entry.clase === 'CONDICIONES_UBICACION' && entry.clave === normalized(location.id) && entry.datos?.activo)?.datos;
      const structuredKnown = Boolean(data.categoriesAvailable && requirements && capabilities?.completo && Array.isArray(requirements.etiquetas) && Array.isArray(capabilities.etiquetas));
      const missingConditions = structuredKnown ? requirements.etiquetas.filter((tag) => !capabilities.etiquetas.includes(tag)) : [];
      if (missingConditions.length) { excluded.push({ location, reason: `Faltan condiciones declaradas completas: ${missingConditions.join(', ')}` }); continue; }
      const documentaryAllowed = Boolean(inventoryLoaded && data.rulesAvailable && data.categoriesAvailable && !categoryUnknown && structuredKnown && weightKnown && rule?.datos?.decision === 'PERMITIDO' && rule?.datos?.mezcla_sku === 'PERMITIDA' && rule?.datos?.mezcla_lote === 'PERMITIDA' && !String(rule?.datos?.restricciones || '').trim() && !String(rule?.datos?.tipo_almacenamiento || '').trim() && !String(rule?.datos?.condicion_fisica || '').trim());
      const preferred = data.preference?.datos?.activo && geometry && normalized(data.preference.datos.zona_preferente) === normalized(geometry.zona);
      const alternative = data.preference?.datos?.activo && geometry && normalized(data.preference.datos.zona_alternativa) === normalized(geometry.zona);
      let distance = null;
      if (data.hasOrigin && geometry && normalized(geometry.zona) === normalized(values.zone)) {
        const turn = Number(geometry.giro_grados) * Math.PI / 180;
        const centerX = Number(geometry.x_cm) + (Number(geometry.largo_cm)*Math.cos(turn) - Number(geometry.ancho_cm)*Math.sin(turn))/2;
        const centerY = Number(geometry.y_cm) + (Number(geometry.largo_cm)*Math.sin(turn) + Number(geometry.ancho_cm)*Math.cos(turn))/2;
        const calculated = Math.hypot(centerX - Number(values.originX), centerY - Number(values.originY));
        if (Number.isFinite(calculated)) distance = calculated;
      }
      rows.push({ location, capacity, estimate, weightKnown, sameSku, distance, rule, preferred, alternative, targetCategory, categoryUnknown, documentaryAllowed, structuredKnown });
    }
    const ordered = rows.sort((a,b) => (data.preference?.datos?.prioridad === 'ALTERNATIVA' ? Number(Boolean(b.alternative)) - Number(Boolean(a.alternative)) : Number(Boolean(b.preferred)) - Number(Boolean(a.preferred))) || (data.preference?.datos?.prioridad === 'ALTERNATIVA' ? Number(Boolean(b.preferred)) - Number(Boolean(a.preferred)) : Number(Boolean(b.alternative)) - Number(Boolean(a.alternative))) || Number(b.sameSku) - Number(a.sameSku) || (preferAbs ? Number(b.location.es_ubicacion_abs) - Number(a.location.es_ubicacion_abs) : 0) || (a.distance ?? Infinity) - (b.distance ?? Infinity) || normalized(a.location.ubicacion).localeCompare(normalized(b.location.ubicacion), 'es', { numeric: true }));
    return { candidates: ordered, excluded };
  }, [data, catalog, inventory, sku, values, allowed, preferAbs, inventoryLoaded]);
  const { candidates, excluded } = evaluation;
  const input = 'mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal';
  const invalidate = () => { setData(null); setError(''); };
  return <section className="rounded-xl border border-blue-200 bg-white p-4"><h3 className="font-bold text-slate-900">Candidatos con capacidad declarada · {sku}</h3><p className="mt-1 text-xs text-slate-500">Solo posiciones generales activas del catálogo cargado con espacio declarado respaldado por una verificación completa y dentro de la vigencia informada al consultar. Se usa una cuadrícula uniforme; no confirma disponibilidad física, compatibilidad ni reserva. Debe revisarse antes de actuar.</p>{error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
    <form onSubmit={submit} className="mt-3 space-y-3"><fieldset disabled={loading} className="space-y-3 disabled:opacity-60"><div className="grid gap-3 sm:grid-cols-2">{[['productLength','Largo embalaje (cm)'],['productWidth','Ancho embalaje (cm)'],['productHeight','Alto embalaje (cm)'],['quantity','Cantidad simulada'],['clearance','Holgura por dimensión (cm)'],['weight','Peso unitario (kg, opcional)']].map(([field,label]) => <label key={field} className="text-xs font-bold">{label}<input type="number" min="0" step={field === 'quantity' ? '1' : 'any'} value={values[field]} onChange={(event) => { setValues({ ...values, [field]: event.target.value }); invalidate(); }} className={input} /></label>)}</div><div><p className="text-xs font-bold">Orientaciones permitidas</p><div className="mt-2 grid gap-2 sm:grid-cols-2">{orientationOptions.map((option) => <label key={option.id} className="flex items-center gap-2 text-xs"><input type="checkbox" checked={allowed.includes(option.id)} onChange={(event) => { const checked = event.target.checked; setAllowed((previous) => checked ? [...previous, option.id] : previous.filter((id) => id !== option.id)); invalidate(); }} />{option.label}</label>)}</div></div><label className="flex items-center gap-2 text-xs font-bold"><input type="checkbox" checked={preferAbs} onChange={(event) => { setPreferAbs(event.target.checked); invalidate(); }} />Preferir posiciones marcadas ABS (decisión del usuario)</label><details><summary className="cursor-pointer text-xs font-bold">Referencia de proximidad opcional</summary><p className="mt-1 text-xs text-slate-500">Distancia lineal aproximada entre coordenadas declaradas de una misma zona; no considera rutas, pasillos ni obstáculos.</p><div className="mt-2 grid gap-2 sm:grid-cols-3">{[['zone','Zona'],['originX','Origen X (cm)'],['originY','Origen Y (cm)']].map(([field,label]) => <label key={field} className="text-xs font-bold">{label}<input type={field === 'zone' ? 'text' : 'number'} value={values[field]} onChange={(event) => { setValues({ ...values, [field]: event.target.value }); invalidate(); }} className={input} /></label>)}</div></details></fieldset><button disabled={loading} className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">{loading ? 'Consultando…' : 'Buscar candidatos'}</button></form>
    {data && <div className="mt-4 space-y-2"><p className="text-xs text-slate-600">{candidates.length} candidatos con geometría suficiente entre las declaraciones visibles consultadas. Se prioriza la zona ABS configurada, la coincidencia del SKU en CCO y, si están disponibles, la preferencia ABS solicitada y la distancia lineal; no se calcula un puntaje. Consulta: {new Date(data.evaluatedAt).toLocaleString('es-CL')}.</p>{data.hasOrigin && !data.geometryAvailable && <p className="text-xs text-amber-800">No se pudo consultar la geometría; proximidad NO EVALUABLE.</p>}{!candidates.length && <p className="text-sm text-slate-600">No se encontraron candidatos en los datos visibles. Esto no demuestra que no exista espacio físico.</p>}{candidates.slice(0, limit).map(({ location, capacity, estimate, weightKnown, sameSku, distance, rule, preferred, alternative, targetCategory, categoryUnknown, documentaryAllowed, structuredKnown }) => <article key={location.id} className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm"><strong>{location.ubicacion} {location.es_ubicacion_abs ? '· posición ABS' : ''}</strong><p className="mt-1 text-slate-700">Cuadrícula estimada: {estimate.best.distribution.join(' × ')} · máximo geométrico {estimate.geometric} · {estimate.best.label}.</p><p className="mt-1 text-xs text-slate-600">{sameSku ? 'SKU con registro CCO en esta ubicación' : 'Sin coincidencia de SKU en registros cargados'} · Peso: {weightKnown ? 'dentro del peso libre declarado' : 'NO EVALUABLE'} · Proximidad: {distance === null ? 'NO EVALUABLE' : `${distance.toFixed(1)} cm en línea recta`}</p><p className="mt-1 text-xs text-slate-700">Resultado documental: {documentaryAllowed ? 'PERMITIDO CON LOS DATOS CARGADOS' : 'NO CONFIRMADO'}. Categoría: {targetCategory || 'SIN DEFINIR'} · mezcla por categorías: {categoryUnknown ? 'NO CONFIRMADA' : 'SIN PROHIBICIÓN DOCUMENTADA EN REGISTROS CARGADOS'}. Condiciones estructuradas: {structuredKnown ? 'COMPATIBLES SEGÚN CONFIGURACIÓN' : 'NO CONFIRMADAS'}. Compatibilidad documental: {!data.rulesAvailable ? 'FUENTE NO DISPONIBLE O INCOMPLETA' : !rule ? 'NO CONFIRMADA' : `${rule.datos.decision} · Mezcla SKU: ${rule.datos.mezcla_sku} · Mezcla lote: ${rule.datos.mezcla_lote} · Almacenamiento: ${rule.datos.tipo_almacenamiento || 'SIN DEFINIR'} · Condición: ${rule.datos.condicion_fisica || 'SIN DEFINIR'} · ${rule.datos.restricciones || 'sin restricciones descritas'}`}. PERMITIDO se limita a las reglas y fuentes cargadas; no prueba disponibilidad ni condiciones físicas. Las mezclas requieren comprobación física; la partida no se evalúa en esta consulta. Zona ABS: {!data.preferenceAvailable || !data.geometryAvailable ? 'NO EVALUABLE' : preferred ? 'PREFERENTE CONFIGURADA' : alternative ? 'ALTERNATIVA CONFIGURADA' : 'SIN COINCIDENCIA CONFIGURADA'}.</p><p className="mt-1 text-xs text-slate-500">Capacidad declarada el {new Date(capacity.creado_en).toLocaleString('es-CL')} y vigente según registro hasta {new Date(capacity.vigente_hasta).toLocaleString('es-CL')}. {capacity.nota} Confirma en terreno antes de decidir.</p><button type="button" onClick={() => onConsult(location.ubicacion)} className="mt-2 text-xs font-bold text-orange-700">Abrir consultor</button></article>)}{excluded.length > 0 && <details className="rounded-lg border border-amber-200 bg-amber-50 p-3"><summary className="cursor-pointer text-xs font-bold">{excluded.length} posiciones excluidas de las capacidades consultadas</summary>{excluded.slice(0,100).map(({ location, reason }) => <p key={location.id} className="mt-1 text-xs text-slate-700">{location.ubicacion}: PROHIBIDO PARA ESTA EVALUACIÓN · {reason}</p>)}{excluded.length > 100 && <p className="text-xs">Lista limitada a 100 exclusiones.</p>}</details>}{candidates.length > limit && <button type="button" onClick={() => setLimit((value) => value + 20)} className="text-sm font-bold text-orange-700">Mostrar más</button>}</div>}
  </section>;
}
