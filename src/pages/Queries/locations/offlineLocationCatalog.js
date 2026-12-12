import Dexie from 'dexie';
import { getCurrentUserId } from '../../../lib/syncManager';
import { fetchLocationCatalog } from './locationReadService';
import { supabase } from '../../../supabase';
import { withTimeout } from '../../../lib/supabaseQuery';

// Almacén independiente: no comparte ni procesa la cola de operaciones.
const offlineCatalog = new Dexie('CCO_OfflineLocationCatalog');
offlineCatalog.version(1).stores({ snapshots: 'userId' });
offlineCatalog.version(2).stores({ snapshots: 'userId', productSnapshots: 'userId' });

async function requireOwner() {
  const userId = await getCurrentUserId();
  if (!userId) throw new Error('No hay una sesión identificable para este dispositivo.');
  return userId;
}

export async function readOfflineLocationCatalog() {
  const userId = await requireOwner();
  return (await offlineCatalog.snapshots.get(userId)) || null;
}

export async function downloadOfflineLocationCatalog({ signal } = {}) {
  const userId = await requireOwner();
  const locations = await fetchLocationCatalog({ signal });
  if (signal?.aborted) throw new Error('Descarga cancelada. La copia anterior se conserva.');
  if ((await requireOwner()) !== userId) throw new Error('Cambió la sesión. La copia anterior se conserva.');
  if (signal?.aborted) throw new Error('Descarga cancelada. La copia anterior se conserva.');
  const snapshot = { userId, capturedAt: new Date().toISOString(), locations };
  // Reemplazo de un único registro: si falla la escritura se conserva el anterior.
  await offlineCatalog.snapshots.put(snapshot);
  return snapshot;
}

export async function removeOfflineLocationCatalog() {
  const userId = await requireOwner();
  await offlineCatalog.snapshots.delete(userId);
}

// Copia separada, optativa, solo referencias documentales visibles bajo RLS.
export async function downloadOfflineLocationReferences({ signal, includeObservations = false } = {}) {
  const userId = await requireOwner(); const rows = []; let cursor = null; let partial = false;
  for (;;) {
    let query = supabase.from('wms_ubicaciones').select('id,ubicacion,codigo,descripcion,serie,partida,registrado_putaway').order('id').limit(500);
    if (cursor) query = query.gt('id', cursor);
    const { data, error } = await withTimeout(query, { signal, label: 'Referencias locales PDA' });
    if (error) throw error;
    const batch = data || []; rows.push(...batch);
    if (batch.length < 500) break;
    if (rows.length >= 10000) { partial = true; break; }
    cursor = batch[batch.length-1].id;
  }
  const locations = await fetchLocationCatalog({ signal });
  const observations = []; let observationsPartial = false;
  const units = []; const unitStates = []; const unitItems = []; let unitsPartial = false;
  if (includeObservations) {
    let after = null;
    for (;;) {
      let query = supabase.from('wms_ubicacion_observaciones').select('id,ubicacion_id,unidad_id,codigo_sku,partida,serie,estado,creado_en').in('estado',['VERIFICADO','CON_DIFERENCIAS']).order('id').limit(500);
      if (after) query = query.gt('id',after);
      const { data, error } = await withTimeout(query, { signal, label: 'Observaciones para verificación offline' });
      if (error) throw error;
      const batch=data || []; observations.push(...batch);
      if (batch.length<500) break;
      if (observations.length>=5000) { observationsPartial=true; break; }
      after=batch[batch.length-1].id;
    }
  }
  if (includeObservations) {
    const readPages = async (table, fields, key, limit, modify = (query) => query) => {
      const result=[]; let after=null; let clipped=false;
      for (;;) {
        let query=modify(supabase.from(table).select(fields)).order(key).limit(500);
        if (after) query=query.gt(key,after);
        const { data, error }=await withTimeout(query,{signal,label:'Unidades para consulta offline'});
        if (error) throw error;
        const batch=data || []; result.push(...batch);
        if (batch.length<500) break;
        if (result.length>=limit) { clipped=true; break; }
        after=batch[batch.length-1][key];
      }
      return { rows: result, clipped };
    };
    const [unitResult,stateResult,itemResult]=await Promise.all([
      readPages('wms_unidades_logisticas_registro','id,codigo,tipo','id',3000),
      readPages('wms_unidad_estado_declarado','unidad_id,ubicacion_id,revision,actualizado_en','unidad_id',3000),
      readPages('wms_unidad_items_declarados','id,unidad_id,codigo_sku,partida,serie,verificado','id',5000,(query)=>query.not('unidad_id','is',null).eq('activo',true))
    ]);
    units.push(...unitResult.rows); unitStates.push(...stateResult.rows); unitItems.push(...itemResult.rows);
    unitsPartial=unitResult.clipped || stateResult.clipped || itemResult.clipped;
  }
  if (signal?.aborted || (await requireOwner()) !== userId) throw new Error('Sesión cambiada o descarga cancelada. Se conserva la copia anterior.');
  const snapshot = { userId, capturedAt: new Date().toISOString(), rows, locations, partial, observations, observationsIncluded: includeObservations, observationsPartial, units, unitStates, unitItems, unitsIncluded: includeObservations, unitsPartial };
  await offlineCatalog.productSnapshots.put(snapshot);
  return snapshot;
}

export async function readOfflineLocationReferences() {
  const userId = await requireOwner();
  return (await offlineCatalog.productSnapshots.get(userId)) || null;
}
