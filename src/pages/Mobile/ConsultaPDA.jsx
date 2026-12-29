import { useState, useRef, useEffect } from 'react';
import {
  Search,
  ArrowLeft,
  Camera,
  Package,
  MapPin,
  Boxes,
  Loader2,
  WifiOff,
  X
} from 'lucide-react';
import { supabase } from '../../supabase';
import { toast } from 'sonner';
import { Haptics, ImpactStyle } from '@capacitor/haptics';
import useBarcodeScanner from '../../hooks/useBarcodeScanner';
import useOnlineStatus from '../../hooks/useOnlineStatus';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import OfflineLocationCatalog from '../Queries/locations/OfflineLocationCatalog.jsx';
import LocationDrafts from '../Queries/locations/LocationDrafts.jsx';
import LocationCommandQueue from '../Queries/locations/LocationCommandQueue.jsx';
import LocationFindings from '../Queries/locations/LocationFindings';
import OfflineLocationVerification from '../Queries/locations/OfflineLocationVerification';
import OfflineLocationFinding from '../Queries/locations/OfflineLocationFinding';
import OfflineUnitLookup from '../Queries/locations/OfflineUnitLookup';
import { downloadOfflineLocationReferences, readOfflineLocationReferences } from '../Queries/locations/offlineLocationCatalog';

const hasControlCharacters = (value) => [...value].some((char) => char.charCodeAt(0) < 32);

// Consulta de stock desde el PDA: busca por SKU, descripción o ubicación en
// wms_ubicaciones (stock físico ubicado) y agrupa por producto mostrando dónde
// está y cuánto hay. Reemplaza el antiguo placeholder "Próximamente".
const ConsultaPDA = ({ onHome }) => {
  const { canAccessRoute, hasPermission, user } = useAuth();
  const navigate = useNavigate();
  const { startScan, isScanning, isSupportedDevice } = useBarcodeScanner();
  const online = useOnlineStatus();
  const [q, setQ] = useState('');
  const [locationTool, setLocationTool] = useState('');
  const [snapshotInfo, setSnapshotInfo] = useState(null);
  const [snapshotBusy, setSnapshotBusy] = useState(false);
  const [snapshotResult, setSnapshotResult] = useState(null);
  const [unitSearch, setUnitSearch] = useState('');
  const [buscando, setBuscando] = useState(false);
  const [grupos, setGrupos] = useState(null); // null = aún no busca
  const inputRef = useRef(null);
  const requestRef = useRef(0);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => { requestRef.current += 1; setGrupos(null); setSnapshotResult(null); setSnapshotInfo(null); let active = true; readOfflineLocationReferences().then((snapshot) => { if (active && snapshot?.userId === user?.auth_uid) setSnapshotInfo(snapshot); }).catch(() => {}); return () => { active = false; }; }, [user?.auth_uid]);
  const downloadReferences = async () => {
    setSnapshotBusy(true);
    try { const snapshot = await downloadOfflineLocationReferences({ includeObservations: hasPermission('manage_locations') }); if (snapshot.userId === user?.auth_uid) { setSnapshotInfo(snapshot); toast.success('Referencias guardadas en este dispositivo.'); } }
    catch (err) { toast.error(err?.message || 'No se pudieron descargar referencias.'); }
    finally { setSnapshotBusy(false); }
  };

  const buscar = async (termRaw) => {
    let term = (termRaw ?? q).trim();
    if (!term) return;
    if (/^https?:\/\//i.test(term)) {
      try {
        const url = new URL(term);
        if (url.pathname !== '/queries/locations') throw new Error('QR no compatible');
        const unidad = url.searchParams.get('unidad');
        if (unidad) {
          if (!canAccessRoute('/queries/locations') || !hasPermission('manage_locations')) throw new Error('No tienes acceso a la consulta de unidades.');
          if (unidad.length > 100 || hasControlCharacters(unidad)) throw new Error('Código de unidad no válido.');
          if (!online) { setUnitSearch(unidad); setLocationTool('unidades'); return; }
          navigate(`/queries/locations?${new URLSearchParams({ unidad }).toString()}`);
          return;
        }
        term = (url.searchParams.get('ubicacion') || '').trim();
        if (!term || term.length > 100 || hasControlCharacters(term)) throw new Error('El QR no contiene una ubicación válida.');
        setQ(term);
      } catch (err) { toast.error(err?.message || 'QR de CCO no válido.'); return; }
    }
    const like = term.replace(/[%_,()."\\]/g, '').trim();
    if (!like || like.length > 100) { toast.error('Ingresa una búsqueda válida de hasta 100 caracteres.'); return; }
    const request = ++requestRef.current;
    setBuscando(true);
    try {
      let data; let uses = new Map();
      if (!online) {
        const snapshot = await readOfflineLocationReferences();
        if (!snapshot || snapshot.userId !== user?.auth_uid) throw new Error('No hay copia de referencias para esta sesión. Descárgala con conexión.');
        const query = like.toUpperCase();
        data = snapshot.rows.filter((row) => [row.codigo,row.ubicacion,row.descripcion,row.serie,row.partida].some((value) => String(value || '').toUpperCase().includes(query))).slice(0,300);
        uses = new Map(snapshot.locations.map((row) => [String(row.ubicacion || '').trim().toUpperCase(), row.tipo_uso]));
        if (request !== requestRef.current) return;
        setSnapshotResult({ capturedAt: snapshot.capturedAt, partial: snapshot.partial });
      } else {
        const result = await supabase.from('wms_ubicaciones').select('ubicacion, codigo, descripcion, cantidad, serie, partida, registrado_putaway').or(`codigo.ilike.%${like}%,ubicacion.ilike.%${like}%,descripcion.ilike.%${like}%,serie.ilike.%${like}%,partida.ilike.%${like}%`).limit(300);
        if (result.error) throw result.error;
        if (request !== requestRef.current) return;
        data = result.data || []; setSnapshotResult(null);
        const locations = [...new Set(data.map((row) => row.ubicacion).filter(Boolean))];
        if (locations.length) {
          const catalog = await supabase.from('wms_ubicaciones_maestras').select('ubicacion,tipo_uso').in('ubicacion', locations);
          if (!catalog.error) uses = new Map((catalog.data || []).map((row) => [String(row.ubicacion || '').trim().toUpperCase(), row.tipo_uso]));
        }
      }
      if (request !== requestRef.current) return;

      // Agrupar por código: total + lista de ubicaciones.
      const map = new Map();
      (data || []).forEach((r) => {
        const key = r.codigo || r.ubicacion || '—';
        const g = map.get(key) || {
          codigo: r.codigo || '',
          descripcion: r.descripcion || '',
          total: 0,
          ubicaciones: []
        };
        const visual = Boolean(r.registrado_putaway) && Number(r.cantidad || 0) <= 0;
        g.total += visual ? 0 : Number(r.cantidad) || 0;
        if (r.ubicacion)
          g.ubicaciones.push({ ubicacion: r.ubicacion, cantidad: Number(r.cantidad) || 0, serie: r.serie, partida: r.partida, visual, uso: uses.get(String(r.ubicacion).trim().toUpperCase()) || null });
        if (!g.descripcion && r.descripcion) g.descripcion = r.descripcion;
        map.set(key, g);
      });
      const res = [...map.values()].sort((a, b) => b.total - a.total);
      setGrupos(res);
      if (!res.length) toast.info('Sin resultados para esa búsqueda');
    } catch (err) {
      if (request !== requestRef.current) return;
      toast.error(`Error al consultar: ${err.message || 'desconocido'}`);
      setGrupos(null);
    } finally {
      if (request === requestRef.current) setBuscando(false);
    }
  };

  const escanear = async () => {
    await startScan({
      onScan: (value) => {
        try {
          Haptics.impact({ style: ImpactStyle.Light });
        } catch (_) {
          /* noop */
        }
        const v = value.trim();
        setQ(v);
        buscar(v);
      },
      onError: (msg) => toast.error(msg)
    });
  };

  const onSubmit = (e) => {
    e.preventDefault();
    buscar();
  };

  return (
    <div className="anim-slide-in min-h-dvh bg-black text-white flex flex-col font-mono">
      {/* Header (respeta el notch/barra de estado) */}
      <div
        className="bg-blue-900 p-3 flex justify-between items-center"
        style={{ paddingTop: 'max(0.75rem, env(safe-area-inset-top))' }}
      >
        <div className="flex items-center gap-2">
          <button onClick={onHome} className="text-blue-300 hover:text-white" aria-label="Volver">
            <ArrowLeft size={20} />
          </button>
          <span className="text-sm font-bold text-blue-300">CONSULTA DE UBICACIONES</span>
        </div>
        {!online && (
          <span className="flex items-center gap-1 text-[10px] font-bold text-rose-300 bg-rose-950/60 px-2 py-1 rounded-md">
            <WifiOff size={11} /> SIN SEÑAL
          </span>
        )}
      </div>

      {/* Buscador */}
      <form onSubmit={onSubmit} className="p-3 bg-slate-900 border-b border-slate-800">
        <div className="flex gap-2">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-blue-400" size={18} />
            <input
              ref={inputRef}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="SKU, ubicación, lote o serie…"
              autoComplete="off"
              className="w-full bg-slate-800 border border-slate-600 rounded-lg py-3 pl-10 pr-9 text-white font-bold outline-none focus:border-blue-400 min-h-[44px]"
            />
            {q && (
              <button
                type="button"
                onClick={() => {
                  requestRef.current += 1;
                  setBuscando(false);
                  setQ('');
                  setGrupos(null);
                  inputRef.current?.focus();
                }}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-500 hover:text-white p-1"
                aria-label="Limpiar"
              >
                <X size={16} />
              </button>
            )}
          </div>
          {isSupportedDevice && (
            <button
              type="button"
              onClick={escanear}
              disabled={isScanning}
              className="px-4 min-w-[44px] bg-blue-600 active:bg-blue-700 text-white rounded-lg flex items-center justify-center disabled:opacity-50"
              aria-label="Escanear"
            >
              <Camera size={20} />
            </button>
          )}
          <button
            type="submit"
            disabled={buscando || !q.trim()}
            className="px-4 min-w-[44px] bg-blue-500 active:bg-blue-600 text-black font-bold rounded-lg flex items-center justify-center disabled:opacity-40"
          >
            {buscando ? <Loader2 size={20} className="animate-spin" /> : <Search size={20} />}
          </button>
        </div>
      </form>
      <div className="px-3 py-2 text-xs text-slate-400">Registros CCO; Softland es la fuente oficial del stock. Máximo 300 filas por búsqueda. {canAccessRoute('/queries/locations') && <Link className="font-bold text-blue-300 underline" to="/queries/locations">Abrir Ubicaciones</Link>}</div>

      {canAccessRoute('/queries/locations') && <section className="space-y-2 bg-slate-900 p-3"><div className="flex flex-wrap gap-2"><button type="button" onClick={() => setLocationTool(locationTool === 'catalogo' ? '' : 'catalogo')} className="rounded border border-blue-400 px-3 py-2 text-xs font-bold">Catálogo sin conexión</button>{hasPermission('manage_locations') && <><button type="button" onClick={() => setLocationTool(locationTool === 'borradores' ? '' : 'borradores')} className="rounded border border-blue-400 px-3 py-2 text-xs font-bold">Observaciones pendientes</button><button type="button" onClick={() => setLocationTool(locationTool === 'cola' ? '' : 'cola')} className="rounded border border-blue-400 px-3 py-2 text-xs font-bold">Estado de sincronización</button><button type="button" onClick={() => setLocationTool(locationTool === 'unidades' ? '' : 'unidades')} className="rounded border border-blue-400 px-3 py-2 text-xs font-bold">Pallets offline</button><button type="button" onClick={() => setLocationTool(locationTool === 'verificacion' ? '' : 'verificacion')} className="rounded border border-blue-400 px-3 py-2 text-xs font-bold">Verificación offline</button><button type="button" onClick={() => setLocationTool(locationTool === 'hallazgos' ? '' : 'hallazgos')} className="rounded border border-blue-400 px-3 py-2 text-xs font-bold">Hallazgos</button></>}</div><p className="text-xs text-slate-300">La copia local debe descargarse con conexión; las operaciones pendientes se conservan por usuario hasta confirmación. Las verificaciones offline requieren observaciones descargadas; la consulta de pallets offline requiere una copia previa de unidades.</p>{locationTool && <div className="max-h-[65vh] overflow-auto rounded-lg bg-slate-100 pt-3 font-sans text-slate-900">{locationTool === 'catalogo' && <OfflineLocationCatalog key={user?.auth_uid || 'anonymous'} />}{locationTool === 'borradores' && hasPermission('manage_locations') && <LocationDrafts key={user?.auth_uid || 'anonymous'} />}{locationTool === 'cola' && hasPermission('manage_locations') && <LocationCommandQueue key={user?.auth_uid || 'anonymous'} />}{locationTool === 'hallazgos' && hasPermission('manage_locations') && (online ? <LocationFindings key={user?.auth_uid || 'anonymous'} /> : <OfflineLocationFinding key={user?.auth_uid || 'anonymous'} snapshot={snapshotInfo?.userId === user?.auth_uid ? snapshotInfo : null} />)}{locationTool === 'unidades' && hasPermission('manage_locations') && <OfflineUnitLookup key={user?.auth_uid || 'anonymous'} initialCode={unitSearch} snapshot={snapshotInfo?.userId === user?.auth_uid ? snapshotInfo : null} />}{locationTool === 'verificacion' && hasPermission('manage_locations') && <OfflineLocationVerification key={user?.auth_uid || 'anonymous'} snapshot={snapshotInfo?.userId === user?.auth_uid ? snapshotInfo : null} />}</div>}</section>}

      {canAccessRoute('/queries/locations') && <div className="px-3 py-2 text-xs text-slate-300"><button type="button" disabled={!online || snapshotBusy} onClick={downloadReferences} className="rounded border border-blue-400 px-3 py-2 font-bold disabled:opacity-50">{snapshotBusy ? 'Descargando…' : 'Guardar referencias SKU/lote/serie para consulta offline'}</button>{snapshotInfo?.userId === user?.auth_uid && <p className="mt-1">Copia: {new Date(snapshotInfo.capturedAt).toLocaleString('es-CL')} · {snapshotInfo.rows.length} referencias{snapshotInfo.partial ? ' · LIMITADA' : ''}. No contiene cantidades, no está cifrada y puede estar desactualizada. {snapshotInfo.observationsIncluded ? `${snapshotInfo.observations?.length || 0} observaciones guardadas${snapshotInfo.observationsPartial ? ' · LIMITADAS' : ''}.` : 'Sin observaciones descargadas.'}</p>}{snapshotResult && <p className="mt-1 font-bold text-amber-300">Resultados de copia offline {new Date(snapshotResult.capturedAt).toLocaleString('es-CL')}{snapshotResult.partial ? ' · COPIA LIMITADA' : ''}; no confirman ubicación actual ni stock.</p>}</div>}
      {/* Resultados */}
      <div
        className="flex-1 overflow-y-auto p-3 space-y-3"
        style={{ paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}
      >
        {grupos === null && (
          <div className="anim-fade-up flex flex-col items-center justify-center h-full text-center gap-4 text-slate-400">
            <div className="pda-scan-reticle pda-scan-reticle-blue">
              <span className="pda-laser-sweep" aria-hidden="true" />
              <Search size={40} className="text-blue-400 pda-float" />
            </div>
            <p className="text-sm">Escanea o escribe para consultar ubicaciones</p>
          </div>
        )}
        {grupos !== null && !buscando && grupos.length === 0 && (
          <div className="flex flex-col items-center justify-center h-full text-center gap-3 text-slate-600">
            <Package size={40} />
            <p className="text-sm">Sin resultados</p>
          </div>
        )}
        {grupos?.map((g) => (
          <div
            key={g.codigo || g.descripcion}
            className="anim-fade-up bg-slate-900 border border-slate-800 rounded-xl overflow-hidden"
          >
            <div className="p-3 bg-slate-800/60 flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="text-blue-400 font-black text-lg truncate">{g.codigo || '—'}</div>
                <div className="text-slate-300 text-xs truncate">
                  {g.descripcion || 'Sin descripción'}
                </div>
              </div>
              <div className="text-right shrink-0">
                <div className="text-[10px] text-slate-500 uppercase">Cantidad CCO</div>
                <div className="text-2xl font-black text-white flex items-center gap-1">
                  <Boxes size={16} className="text-slate-500" />
                  {snapshotResult ? 'NO DISPONIBLE' : g.total}
                </div>
              </div>
            </div>
            <div className="divide-y divide-slate-800">
              {g.ubicaciones.length === 0 ? (
                <div className="px-3 py-2 text-xs text-slate-500">Sin ubicación registrada</div>
              ) : (
                g.ubicaciones.map((u, i) => (
                  <div key={i} className="px-3 py-2 text-sm">
                    <div className="flex items-center justify-between gap-2"><span className="flex items-center gap-1.5 text-emerald-400 font-bold"><MapPin size={13} />{u.ubicacion}</span><span className="text-white font-black">{snapshotResult ? 'Referencia histórica' : u.visual ? 'Referencia visual' : u.cantidad}</span></div>
                    {(u.partida || u.serie) && <p className="mt-1 text-xs text-slate-400">Partida: {u.partida || '—'} · Serie: {u.serie || '—'}</p>}
                    {u.uso === 'CALIDAD' && <p className="mt-1 text-xs font-bold text-amber-300">Ubicación de Calidad: no retirar productos de aquí.</p>}
                    {!u.uso && <p className="mt-1 text-xs text-slate-400">Uso de ubicación sin información; confirmar restricciones.</p>}
                  </div>
                ))
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

export default ConsultaPDA;
