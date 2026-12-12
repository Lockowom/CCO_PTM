import { useEffect, useState } from 'react';
import { supabase } from '../../../supabase';
import { withTimeout } from '../../../lib/supabaseQuery';

const labelDate = (value) => {
  const date = new Date(value);
  return value && Number.isFinite(date.getTime()) ? date.toLocaleString('es-CL', { timeZone: 'America/Santiago' }) : 'FECHA NO DISPONIBLE';
};
const readResult = (result) => result.status === 'fulfilled' && result.value && !result.value.error ? { available: true, data: result.value.data, count: result.value.count } : { available: false };

// Evidencia observable, sin convertir datos incompletos en una calificación.
export default function LocationEvidence({ locationId }) {
  const [state, setState] = useState(null);
  const [revision, setRevision] = useState(0);
  const [maxAgeDays, setMaxAgeDays] = useState('');
  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    setState(null);
    const queries = [
      supabase.from('wms_ubicacion_observaciones').select('id,estado,codigo_sku,creado_en,creado_por').eq('ubicacion_id', locationId).order('creado_en', { ascending: false }).order('id', { ascending: false }).limit(1).maybeSingle(),
      supabase.from('wms_ubicacion_dimensiones_registro').select('largo_cm,ancho_cm,alto_cm,creado_en').eq('ubicacion_id', locationId).order('creado_en', { ascending: false }).order('id', { ascending: false }).limit(1).maybeSingle(),
      supabase.from('wms_ubicacion_hallazgos_consulta').select('id', { count: 'exact', head: true }).eq('ubicacion_id', locationId).in('ultimo_estado_documentado', ['ABIERTO', 'EN_REVISION', 'REABIERTO']),
      supabase.from('wms_ubicacion_verificaciones').select('id,alcance,resultado,creado_en,creado_por').eq('ubicacion_id', locationId).order('creado_en', { ascending: false }).order('id', { ascending: false }).limit(1).maybeSingle(),
      supabase.from('wms_trazabilidad_series_conflictos').select('codigo_sku', { count: 'exact', head: true }).contains('fuentes', [{ ubicacion_id: locationId }])
    ];
    Promise.allSettled(queries.map((query) => withTimeout(query, { signal: controller.signal, label: 'Evidencias de Ubicaciones' }))).then(async (results) => {
      const observation = readResult(results[0]);
      let attachments = observation.available && !observation.data ? { available: true, count: 0 } : { available: false };
      if (observation.data?.id) {
        const evidence = await Promise.allSettled([withTimeout(supabase.from('wms_ubicacion_evidencias').select('id', { count: 'exact', head: true }).eq('observacion_id', observation.data.id), { signal: controller.signal, label: 'Adjuntos de observación' })]);
        attachments = readResult(evidence[0]);
      }
      if (active) setState({ observation, dimensions: readResult(results[1]), findings: readResult(results[2]), verification: readResult(results[3]), conflicts: readResult(results[4]), attachments });
    });
    return () => { active = false; controller.abort(); };
  }, [locationId, revision]);
  const days = Number(maxAgeDays);
  const policyConfigured = maxAgeDays.trim() !== '' && Number.isSafeInteger(days) && days >= 1 && days <= 3650;
  const verifiedAt = Date.parse(state?.verification?.data?.creado_en || '');
  const observationAt = Date.parse(state?.observation?.data?.creado_en || '');
  const latest = state?.verification?.data;
  let confidence = 'NO EVALUABLE';
  let reason = 'Selecciona la vigencia máxima para evaluar la evidencia documental.';
  if (policyConfigured) {
    if (!state || !state.verification.available || !state.observation.available || !state.findings.available || !state.conflicts.available || !state.attachments.available || state.findings.count == null || state.conflicts.count == null) reason = 'Una o más fuentes no están disponibles.';
    else if (state.findings.count > 0 || state.conflicts.count > 0 || latest?.resultado === 'CON_DIFERENCIAS') { confidence = 'REQUIERE REVISIÓN'; reason = 'Hay hallazgos pendientes o diferencias documentadas.'; }
    else if (!latest || latest.alcance !== 'COMPLETA_DECLARADA' || latest.resultado !== 'SIN_DIFERENCIAS' || !Number.isFinite(verifiedAt)) reason = 'Falta una verificación completa declarada y sin diferencias.';
    else if (!state.attachments.count) reason = 'La última observación no tiene evidencia adjunta visible.';
    else if (verifiedAt > Date.now() || Date.now() - verifiedAt > days * 86400000) reason = 'La verificación está fuera del plazo seleccionado o tiene una fecha futura.';
    else if (Number.isFinite(observationAt) && observationAt > verifiedAt) reason = 'Hay una observación posterior que requiere revisión.';
    else { confidence = 'EVIDENCIA DOCUMENTAL VIGENTE'; reason = 'La última verificación completa está dentro del plazo elegido y no hay hallazgos pendientes visibles.'; }
  }
  return <section className="mt-4 space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4" aria-label="Evidencias de la ubicación"><h4 className="font-bold text-slate-800">Evidencias y confianza</h4><label className="block text-xs font-bold text-slate-700">Vigencia máxima seleccionada por el operador (días, 1–3650)<input type="number" min="1" max="3650" step="1" value={maxAgeDays} onChange={(event) => setMaxAgeDays(event.target.value)} className="ml-2 w-28 rounded-lg border border-slate-300 p-2 text-sm" /></label><p className="text-sm font-bold text-slate-700">Confianza documental: {confidence}</p><p className="text-xs text-slate-600">{reason} La evaluación no acredita existencias, capacidad, integridad física ni aprobación de Calidad. El plazo no se guarda ni representa una política corporativa aprobada.</p>
    {!state ? <p className="text-sm text-slate-600">Consultando fuentes…</p> : <dl className="space-y-3 text-sm">
      <div><dt className="font-bold text-slate-700">Última observación registrada</dt><dd className="text-slate-600">{!state.observation.available ? 'FUENTE NO DISPONIBLE' : !state.observation.data ? 'SIN OBSERVACIONES VISIBLES PARA ESTA SESIÓN' : <>{state.observation.data.estado.replaceAll('_', ' ')} · {labelDate(state.observation.data.creado_en)} · SKU: {state.observation.data.codigo_sku || 'NO INFORMADO'}. Una observación no verifica por sí sola toda la posición.</>}</dd></div>
      <div><dt className="font-bold text-slate-700">Última medición declarada</dt><dd className="text-slate-600">{!state.dimensions.available ? 'FUENTE NO DISPONIBLE' : !state.dimensions.data ? 'SIN MEDICIONES VISIBLES PARA ESTA SESIÓN' : <>{state.dimensions.data.largo_cm} × {state.dimensions.data.ancho_cm} × {state.dimensions.data.alto_cm} cm · {labelDate(state.dimensions.data.creado_en)}. No confirma espacio disponible.</>}</dd></div>
      <div><dt className="font-bold text-slate-700">Hallazgos documentados</dt><dd className="text-slate-600">{!state.findings.available || state.findings.count == null ? 'FUENTE NO DISPONIBLE' : `${state.findings.count} hallazgos pendientes visibles.`}</dd></div>
      <div><dt className="font-bold text-slate-700">Evidencia y contradicciones consultadas</dt><dd className="text-slate-600">Adjuntos de la última observación: {!state.attachments.available ? 'FUENTE NO DISPONIBLE' : state.attachments.count} · Conflictos de serie declarada asociados: {!state.conflicts.available ? 'FUENTE NO DISPONIBLE' : state.conflicts.count}. No cubre datos de ERP ni otras fuentes no consultadas.</dd></div>
      <div><dt className="font-bold text-slate-700">Última verificación documentada</dt><dd className="text-slate-600">{!state.verification.available ? 'FUENTE NO DISPONIBLE' : !latest ? 'SIN VERIFICACIÓN VISIBLE' : <>{latest.alcance.replaceAll('_', ' ')} · {latest.resultado.replaceAll('_', ' ')} · {labelDate(latest.creado_en)} · Autor: {latest.creado_por}</>}</dd></div>
    </dl>}
    {state && (!state.observation.available || !state.dimensions.available || !state.findings.available || !state.conflicts.available || !state.attachments.available || state.findings.count == null || state.conflicts.count == null) && <button type="button" onClick={() => setRevision((value) => value + 1)} className="text-sm font-bold text-orange-700">Reintentar fuentes no disponibles</button>}
  </section>;
}
