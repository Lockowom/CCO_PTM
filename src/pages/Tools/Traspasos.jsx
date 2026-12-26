import { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { toast } from 'sonner';
import {
  Archive,
  ArrowLeftRight,
  ArrowRight,
  CalendarDays,
  CalendarRange,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  Edit3,
  FolderOpen,
  GitBranch,
  Inbox,
  Layers,
  Loader2,
  Mail,
  MailCheck,
  Package,
  Plus,
  RotateCcw,
  Search,
  Send,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Wrench,
  X,
  AlertTriangle
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import {
  useAccionesCalidad,
  useAreasCalidad,
  useAccionCorreoEnviado,
  TIPOS_ACCION,
  ESTADO_ACCION_META
} from '../../services/calidadService';
import {
  useTraspasosSync,
  useSaveTraspasosSync,
  useTraspasosCatalogo,
  usePostventaCalidadResueltos,
  ESTADOS_TRASPASO,
  ESTADO_TRASPASO_META,
  uid,
  lotesOf,
  totalCantidad,
  groupRecordsByPeriod,
  buildTraspasoEmail,
  exportTraspasosExcel
} from '../../services/traspasosService';
import useRealtimeTable from '../../hooks/useRealtimeTable';
import TrazabilidadModal from '../Quality/TrazabilidadModal';
import '../Quality/qualityPremium.css';

const TIPOS_BODEGA = new Set(['AJUSTE', 'BAJA', 'TRANSITORIO', 'REACONDICIONAR']);
const TIPO_LABEL = Object.fromEntries(TIPOS_ACCION.map((t) => [t.id, t.label]));
const DICTAMEN_CLS = {
  BAJA: 'bg-rose-50 text-rose-700 border-rose-200',
  RECHAZAR: 'bg-rose-50 text-rose-700 border-rose-200',
  CUARENTENA: 'bg-orange-50 text-orange-700 border-orange-200',
  REPROCESO: 'bg-amber-50 text-amber-700 border-amber-200',
  LIBERAR: 'bg-emerald-50 text-emerald-700 border-emerald-200'
};

const BODEGAS_SUGERIDAS = [
  '113 DISPONIBLE',
  '21 DISPONIBLE',
  '21 TRANSITORIO',
  '22 TRANSITORIO',
  '24 DISPONIBLE',
  '8 POSTVENTA',
  '5 TRANSITORIO',
  '3 SHOWROOM',
  '7 DISPONIBLE',
  '99 BAJA',
  '99 TRANSITORIO'
];

const CUSTOM_OPT = '__CUSTOM__';

function normalizeCatalogItem(item) {
  if (!item) return null;
  const sku = String(item.c ?? item.sku ?? item.codigo ?? item[0] ?? '').trim();
  if (!sku) return null;
  const descripcion = String(item.d ?? item.descripcion ?? item.desc ?? item[1] ?? '').trim();
  const um = String(item.u ?? item.um ?? item[2] ?? 'UNI').trim() || 'UNI';
  return { sku, descripcion, um };
}

// ── Modal: Crear / Editar Traspaso o Ajuste ─────────────────────────────────
function RegistroModal({ moduleType, initial, catalogo, folders, onSave, onClose, saving }) {
  const isTras = moduleType === 'traspasos';
  const [sku, setSku] = useState(initial?.sku || '');
  const [descripcion, setDescripcion] = useState(initial?.descripcion || '');
  const [um, setUm] = useState(initial?.um || 'UNI');
  const [skuAutoHit, setSkuAutoHit] = useState(false);
  const [lotes, setLotes] = useState(
    initial?.lotes?.length
      ? initial.lotes.map((l) => ({
          cantidad: String(l.cantidad ?? ''),
          partida: l.partida || '',
          serie: l.serie || ''
        }))
      : [{ cantidad: '', partida: '', serie: '' }]
  );

  const bodegasList = useMemo(() => {
    const set = new Set(BODEGAS_SUGERIDAS);
    if (initial?.origen) set.add(initial.origen);
    if (initial?.destino) set.add(initial.destino);
    return [...set];
  }, [initial?.origen, initial?.destino]);

  const [origen, setOrigen] = useState(initial?.origen || '113 DISPONIBLE');
  const [origenCustom, setOrigenCustom] = useState(false);
  const [destino, setDestino] = useState(initial?.destino || '21 DISPONIBLE');
  const [destinoCustom, setDestinoCustom] = useState(false);
  const [accion, setAccion] = useState(initial?.accion || 'SUMAR');
  const [obs, setObs] = useState(initial?.obs || '');
  const [conDestSku, setConDestSku] = useState(Boolean(initial?.destSku));
  const [destSku, setDestSku] = useState(initial?.destSku || '');
  const [destDesc, setDestDesc] = useState(initial?.destDesc || '');
  const [destPartida, setDestPartida] = useState(initial?.destPartida || '');
  const [destSerie, setDestSerie] = useState(initial?.destSerie || '');
  const [destVenc, setDestVenc] = useState(initial?.destVenc || '');
  const [folder, setFolder] = useState(initial?.folder || '');
  const [folderCustom, setFolderCustom] = useState(false);
  const [estado, setEstado] = useState(initial?.estado || 'PENDIENTE');
  const [asunto, setAsunto] = useState(initial?.asunto || '');

  const catalogEntries = useMemo(() => {
    const list = [];
    const map = new Map();
    if (Array.isArray(catalogo)) {
      for (const raw of catalogo) {
        const norm = normalizeCatalogItem(raw);
        if (!norm) continue;
        list.push(norm);
        map.set(norm.sku.toUpperCase(), norm);
      }
    }
    return { list, map };
  }, [catalogo]);

  const handleSkuChange = (val) => {
    setSku(val);
    const exact = catalogEntries.map.get(val.trim().toUpperCase());
    if (exact) {
      if (exact.descripcion) setDescripcion(exact.descripcion);
      if (exact.um) setUm(exact.um);
      setSkuAutoHit(true);
    } else {
      setSkuAutoHit(false);
    }
  };

  const handleDestSkuChange = (val) => {
    setDestSku(val);
    const exact = catalogEntries.map.get(val.trim().toUpperCase());
    if (exact && exact.descripcion) {
      setDestDesc(exact.descripcion);
    }
  };

  const skuMatches = useMemo(() => {
    const q = sku.trim().toUpperCase();
    if (q.length < 2 || !catalogEntries.list.length) return [];
    if (catalogEntries.map.has(q)) return [];
    const out = [];
    for (const item of catalogEntries.list) {
      if (item.sku.toUpperCase().includes(q) || item.descripcion.toUpperCase().includes(q)) {
        out.push(item);
        if (out.length >= 6) break;
      }
    }
    return out;
  }, [sku, catalogEntries]);

  const applySku = (item) => {
    setSku(item.sku);
    if (item.descripcion) setDescripcion(item.descripcion);
    if (item.um) setUm(item.um);
    setSkuAutoHit(true);
  };

  const updateLote = (idx, field, value) => {
    setLotes((prev) => prev.map((l, i) => (i === idx ? { ...l, [field]: value } : l)));
  };
  const addLoteRow = () => setLotes((prev) => [...prev, { cantidad: '', partida: '', serie: '' }]);
  const removeLoteRow = (idx) => {
    setLotes((prev) =>
      prev.length > 1 ? prev.filter((_, i) => i !== idx) : [{ cantidad: '', partida: '', serie: '' }]
    );
  };

  const submit = (e) => {
    e.preventDefault();
    if (!sku.trim() || !descripcion.trim() || !um.trim()) {
      toast.error('Completa SKU, descripción y U.M.');
      return;
    }
    const cleanLotes = lotes.map((l) => ({
      cantidad: String(l.cantidad).trim(),
      partida: l.partida.trim(),
      serie: l.serie.trim()
    }));
    if (cleanLotes.some((l) => !l.cantidad)) {
      toast.error('Cada línea de partida/lote necesita su cantidad.');
      return;
    }
    const rec = {
      sku: sku.trim().toUpperCase(),
      descripcion: descripcion.trim(),
      um: um.trim().toUpperCase(),
      lotes: cleanLotes,
      folder: folder.trim(),
      estado,
      asunto: asunto.trim()
    };
    if (isTras) {
      rec.origen = origen.trim();
      rec.destino = destino.trim();
    } else {
      rec.accion = accion;
      rec.obs = obs.trim();
      if (conDestSku && destSku.trim()) {
        rec.destSku = destSku.trim().toUpperCase();
        rec.destDesc = destDesc.trim();
        rec.destPartida = destPartida.trim();
        rec.destSerie = destSerie.trim();
        rec.destVenc = destVenc;
      }
    }
    onSave(rec);
  };

  return createPortal(
    <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-3 sm:p-4">
      <div className="bg-white rounded-3xl shadow-2xl w-full max-w-2xl max-h-[92vh] flex flex-col overflow-hidden border border-slate-200/80">
        <div className="flex items-center justify-between px-6 py-4 bg-gradient-to-r from-slate-950 via-slate-900 to-orange-950 text-white">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-orange-500/20 border border-orange-400/30 flex items-center justify-center text-orange-300">
              {isTras ? <ArrowLeftRight size={19} /> : <SlidersHorizontal size={19} />}
            </div>
            <div>
              <h3 className="font-black text-base tracking-tight">
                {initial?.id
                  ? `Editar ${isTras ? 'Traspaso' : 'Ajuste'}`
                  : `Nuevo ${isTras ? 'Traspaso' : 'Ajuste de Inventario'}`}
              </h3>
              <p className="text-[11px] text-slate-300">
                Sincronizado en tiempo real con Supabase CCO
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-slate-300 hover:bg-white/10 hover:text-white transition-colors"
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={submit} className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2 relative">
              <div className="flex items-center justify-between mb-1">
                <label className="text-[10px] font-black uppercase tracking-wider text-slate-500">
                  SKU / Código *
                </label>
                {skuAutoHit && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10px] font-black text-emerald-700">
                    <Check size={10} /> Detectado en catálogo
                  </span>
                )}
              </div>
              <input
                value={sku}
                onChange={(e) => handleSkuChange(e.target.value)}
                placeholder="Ej. 0AD46651050S"
                className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-sm font-mono font-bold text-slate-900 focus:bg-white focus:border-orange-400 outline-none"
                autoFocus
              />
              {skuMatches.length > 0 && (
                <div className="mt-1 rounded-xl border border-slate-200 bg-white shadow-lg divide-y divide-slate-100 max-h-44 overflow-y-auto">
                  {skuMatches.map((m) => (
                    <button
                      key={m.sku}
                      type="button"
                      onClick={() => applySku(m)}
                      className="w-full text-left px-3 py-2 hover:bg-orange-50 flex items-center justify-between gap-2 text-xs"
                    >
                      <span className="font-mono font-black text-slate-800 shrink-0">{m.sku}</span>
                      <span className="text-slate-500 truncate flex-1">{m.descripcion}</span>
                      <span className="text-[10px] font-bold text-slate-400 shrink-0">{m.um}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div>
              <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500 mb-1">
                U.M *
              </label>
              <input
                value={um}
                onChange={(e) => setUm(e.target.value)}
                placeholder="UNI"
                className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-sm font-bold text-slate-900 focus:bg-white focus:border-orange-400 outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500 mb-1">
              Descripción del producto *
            </label>
            <input
              value={descripcion}
              onChange={(e) => setDescripcion(e.target.value)}
              placeholder="Se completa automáticamente al escribir el SKU"
              className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-sm font-medium text-slate-900 focus:bg-white focus:border-orange-400 outline-none"
            />
          </div>

          {/* Partidas / Lotes / Series */}
          <div className="rounded-2xl border border-slate-200 bg-slate-50/60 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-black uppercase tracking-wider text-slate-600">
                Cantidades, Partidas y Series *
              </span>
              <button
                type="button"
                onClick={addLoteRow}
                className="inline-flex items-center gap-1 rounded-lg bg-orange-100 px-2.5 py-1 text-[11px] font-black text-orange-700 hover:bg-orange-200"
              >
                <Plus size={12} /> Agregar partida
              </button>
            </div>
            {lotes.map((l, idx) => (
              <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={l.cantidad}
                  onChange={(e) => updateLote(idx, 'cantidad', e.target.value)}
                  placeholder="Cant."
                  className="col-span-3 rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-black text-slate-900 outline-none focus:border-orange-400"
                />
                <input
                  value={l.partida}
                  onChange={(e) => updateLote(idx, 'partida', e.target.value)}
                  placeholder="Partida / Lote"
                  className="col-span-4 rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-medium text-slate-800 outline-none focus:border-orange-400"
                />
                <input
                  value={l.serie}
                  onChange={(e) => updateLote(idx, 'serie', e.target.value)}
                  placeholder="Serie (opcional)"
                  className="col-span-4 rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-medium text-slate-800 outline-none focus:border-orange-400"
                />
                <button
                  type="button"
                  onClick={() => removeLoteRow(idx)}
                  className="col-span-1 flex justify-center p-1.5 text-slate-400 hover:text-rose-600"
                  title="Quitar fila"
                >
                  <Trash2 size={14} />
                </button>
              </div>
            ))}
          </div>

          {isTras ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500 mb-1">
                  Bodega Origen
                </label>
                {!origenCustom ? (
                  <select
                    value={bodegasList.includes(origen) ? origen : CUSTOM_OPT}
                    onChange={(e) => {
                      if (e.target.value === CUSTOM_OPT) {
                        setOrigenCustom(true);
                        setOrigen('');
                      } else {
                        setOrigen(e.target.value);
                      }
                    }}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-bold text-slate-800 outline-none focus:border-orange-400"
                  >
                    {bodegasList.map((b) => (
                      <option key={b} value={b}>
                        {b}
                      </option>
                    ))}
                    <option value={CUSTOM_OPT}>+ Otra bodega (escribir)…</option>
                  </select>
                ) : (
                  <div className="flex gap-1.5">
                    <input
                      value={origen}
                      onChange={(e) => setOrigen(e.target.value)}
                      placeholder="Escribir bodega origen"
                      className="flex-1 rounded-xl border border-orange-300 bg-white px-3 py-2 text-sm font-bold text-slate-800 outline-none"
                      autoFocus
                    />
                    <button
                      type="button"
                      onClick={() => {
                        setOrigenCustom(false);
                        if (!origen.trim()) setOrigen('113 DISPONIBLE');
                      }}
                      className="px-2.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-500 hover:bg-slate-50"
                      title="Volver a lista"
                    >
                      <X size={14} />
                    </button>
                  </div>
                )}
              </div>
              <div>
                <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500 mb-1">
                  Bodega Destino
                </label>
                {!destinoCustom ? (
                  <select
                    value={bodegasList.includes(destino) ? destino : CUSTOM_OPT}
                    onChange={(e) => {
                      if (e.target.value === CUSTOM_OPT) {
                        setDestinoCustom(true);
                        setDestino('');
                      } else {
                        setDestino(e.target.value);
                      }
                    }}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-bold text-slate-800 outline-none focus:border-orange-400"
                  >
                    {bodegasList.map((b) => (
                      <option key={b} value={b}>
                        {b}
                      </option>
                    ))}
                    <option value={CUSTOM_OPT}>+ Otra bodega (escribir)…</option>
                  </select>
                ) : (
                  <div className="flex gap-1.5">
                    <input
                      value={destino}
                      onChange={(e) => setDestino(e.target.value)}
                      placeholder="Escribir bodega destino"
                      className="flex-1 rounded-xl border border-orange-300 bg-white px-3 py-2 text-sm font-bold text-slate-800 outline-none"
                      autoFocus
                    />
                    <button
                      type="button"
                      onClick={() => {
                        setDestinoCustom(false);
                        if (!destino.trim()) setDestino('21 DISPONIBLE');
                      }}
                      className="px-2.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-500 hover:bg-slate-50"
                      title="Volver a lista"
                    >
                      <X size={14} />
                    </button>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500 mb-1">
                    Tipo de Ajuste
                  </label>
                  <select
                    value={accion}
                    onChange={(e) => setAccion(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-black text-slate-800 outline-none focus:border-orange-400"
                  >
                    <option value="SUMAR">SUMAR stock (+)</option>
                    <option value="DESCONTAR">DESCONTAR stock (-)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500 mb-1">
                    Observaciones
                  </label>
                  <input
                    value={obs}
                    onChange={(e) => setObs(e.target.value)}
                    placeholder="Motivo del ajuste..."
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-sm text-slate-800 focus:bg-white focus:border-orange-400 outline-none"
                  />
                </div>
              </div>
              <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-600 cursor-pointer">
                <input
                  type="checkbox"
                  checked={conDestSku}
                  onChange={(e) => setConDestSku(e.target.checked)}
                  className="rounded border-slate-300 text-orange-600"
                />
                Ajustar hacia otro SKU destino (cambio de código)
              </label>
              {conDestSku && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 rounded-2xl border border-indigo-200 bg-indigo-50/40 p-3">
                  <input
                    value={destSku}
                    onChange={(e) => handleDestSkuChange(e.target.value)}
                    placeholder="SKU Destino"
                    className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-mono font-bold outline-none"
                  />
                  <input
                    value={destDesc}
                    onChange={(e) => setDestDesc(e.target.value)}
                    placeholder="Descripción destino (auto)"
                    className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs outline-none"
                  />
                  <input
                    value={destPartida}
                    onChange={(e) => setDestPartida(e.target.value)}
                    placeholder="Partida destino"
                    className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs outline-none"
                  />
                  <input
                    value={destSerie}
                    onChange={(e) => setDestSerie(e.target.value)}
                    placeholder="Serie destino"
                    className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs outline-none"
                  />
                  <input
                    type="date"
                    value={destVenc}
                    onChange={(e) => setDestVenc(e.target.value)}
                    className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs outline-none"
                  />
                </div>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500 mb-1">
                Carpeta
              </label>
              {!folderCustom ? (
                <select
                  value={folder === '' || folders.includes(folder) ? folder : CUSTOM_OPT}
                  onChange={(e) => {
                    if (e.target.value === CUSTOM_OPT) {
                      setFolderCustom(true);
                      setFolder('');
                    } else {
                      setFolder(e.target.value);
                    }
                  }}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-800 outline-none focus:border-orange-400"
                >
                  <option value="">Sin carpeta</option>
                  {folders.map((f) => (
                    <option key={f} value={f}>
                      {f}
                    </option>
                  ))}
                  <option value={CUSTOM_OPT}>+ Nueva carpeta…</option>
                </select>
              ) : (
                <div className="flex gap-1">
                  <input
                    value={folder}
                    onChange={(e) => setFolder(e.target.value)}
                    placeholder="Nombre nueva carpeta"
                    className="min-w-0 flex-1 rounded-xl border border-orange-300 bg-white px-2.5 py-2 text-xs font-bold text-slate-800 outline-none"
                    autoFocus
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setFolderCustom(false);
                      setFolder('');
                    }}
                    className="px-2 rounded-xl border border-slate-200 text-slate-500 hover:bg-slate-50"
                    title="Volver a lista"
                  >
                    <X size={13} />
                  </button>
                </div>
              )}
            </div>
            <div>
              <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500 mb-1">
                Estado
              </label>
              <select
                value={estado}
                onChange={(e) => setEstado(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-black text-slate-800 outline-none focus:border-orange-400"
              >
                {ESTADOS_TRASPASO.map((st) => (
                  <option key={st} value={st}>
                    {ESTADO_TRASPASO_META[st].label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500 mb-1">
                Asunto correo (opcional)
              </label>
              <input
                value={asunto}
                onChange={(e) => setAsunto(e.target.value)}
                placeholder="Automático según SKU"
                className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs text-slate-800 focus:bg-white focus:border-orange-400 outline-none"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-orange-600 hover:bg-orange-700 text-xs font-black text-white shadow-sm disabled:opacity-50"
            >
              {saving ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
              {initial?.id ? 'Guardar cambios' : 'Registrar'}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
}

// ── Modal: Generador de Correo (HTML tabla + texto + mailto) ────────────────
function CorreoModal({ mail, onMarkSent, onClose }) {
  const [copiedHtml, setCopiedHtml] = useState(false);

  const copyRichHtml = async () => {
    try {
      if (window.ClipboardItem && navigator.clipboard?.write) {
        const blobHtml = new Blob([mail.html], { type: 'text/html' });
        const blobText = new Blob([mail.text], { type: 'text/plain' });
        await navigator.clipboard.write([
          new window.ClipboardItem({ 'text/html': blobHtml, 'text/plain': blobText })
        ]);
      } else {
        await navigator.clipboard.writeText(mail.text);
      }
      setCopiedHtml(true);
      toast.success('Tabla y correo copiados — pega directamente en Outlook o Gmail');
      setTimeout(() => setCopiedHtml(false), 2500);
    } catch {
      await navigator.clipboard.writeText(mail.text);
      toast.success('Correo copiado como texto');
    }
  };

  const openMailto = () => {
    const subject = encodeURIComponent(mail.subject);
    const body = encodeURIComponent(mail.text);
    window.location.href = `mailto:?subject=${subject}&body=${body}`;
  };

  return createPortal(
    <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-3 sm:p-4">
      <div className="bg-white rounded-3xl shadow-2xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden border border-slate-200/80">
        <div className="flex items-center justify-between px-6 py-4 bg-gradient-to-r from-slate-950 via-slate-900 to-emerald-950 text-white">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/20 border border-emerald-400/30 flex items-center justify-center text-emerald-300">
              <Mail size={19} />
            </div>
            <div>
              <h3 className="font-black text-base tracking-tight">Correo Operativo Listo</h3>
              <p className="text-[11px] text-slate-300">
                {mail.ids.length} registro(s) incluidos · formato tabla PTM
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-slate-300 hover:bg-white/10 hover:text-white"
          >
            <X size={18} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-4">
          <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 block">
                Asunto
              </span>
              <span className="text-sm font-black text-slate-900 break-words">{mail.subject}</span>
            </div>
            <button
              type="button"
              onClick={async () => {
                await navigator.clipboard.writeText(mail.subject);
                toast.success('Asunto copiado');
              }}
              className="shrink-0 inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-100"
            >
              <Copy size={13} /> Copiar asunto
            </button>
          </div>

          <div
            className="rounded-2xl border border-slate-200 bg-white p-5 text-sm text-slate-800 overflow-x-auto shadow-inner"
            dangerouslySetInnerHTML={{ __html: mail.html }}
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 px-6 py-4 bg-slate-50 border-t border-slate-200">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={copyRichHtml}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-xs font-black text-white shadow-sm"
            >
              {copiedHtml ? <Check size={14} className="text-emerald-400" /> : <Copy size={14} />}
              {copiedHtml ? 'Copiado con formato' : 'Copiar tabla (Outlook/Gmail)'}
            </button>
            <button
              type="button"
              onClick={openMailto}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-xs font-bold text-slate-700"
            >
              <Send size={13} /> Abrir en correo
            </button>
          </div>
          <button
            type="button"
            onClick={() => {
              onMarkSent(mail.ids);
              onClose();
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-xs font-black text-white shadow-sm"
          >
            <MailCheck size={15} /> Marcar como Enviado
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}

// ── Bandeja Transversal: Calidad + Postventa Resuelto ───────────────────────
function BandejaTransversal({ onCrearDesdeSolicitud }) {
  const { user, hasPermission } = useAuth();
  const isAdmin = user?.rol === 'ADMIN' || user?.es_admin_delegado;
  const { data: acciones = [] } = useAccionesCalidad();
  const { data: areas = [] } = useAreasCalidad();
  const { data: pvResueltos = [] } = usePostventaCalidadResueltos();
  const correoEnviado = useAccionCorreoEnviado();
  useRealtimeTable('tms_calidad_acciones', ['calidad_acciones'], { debounceMs: 400 });
  useRealtimeTable('tms_postventa_tickets', ['postventa_calidad_resueltos_traspaso'], {
    debounceMs: 600
  });

  const [traza, setTraza] = useState(null);

  const misAreas = useMemo(
    () =>
      new Set(
        areas
          .filter((a) => Array.isArray(a.roles) && a.roles.includes(user?.rol))
          .map((a) => a.codigo)
      ),
    [areas, user?.rol]
  );
  const puedeActuar = (a) =>
    isAdmin ||
    misAreas.has(a.area_responsable) ||
    hasPermission('manage_inventory') ||
    hasPermission('manage_quality');

  // 1) Acciones de Calidad derivadas a Bodega abiertas
  const solicitudesCalidad = useMemo(
    () =>
      acciones.filter(
        (a) =>
          TIPOS_BODEGA.has(a.tipo_accion) && (a.estado === 'PENDIENTE' || a.estado === 'EN_PROCESO')
      ),
    [acciones]
  );

  // 2) Tareas de Calidad en Postventa ya RESUELTAS (listas para traspaso en Inventario)
  const accionesPvResueltas = useMemo(
    () =>
      acciones
        .filter(
          (a) =>
            String(a.area_responsable || '').toUpperCase() === 'POSTVENTA' &&
            a.estado === 'RESUELTA'
        )
        .slice(0, 20),
    [acciones]
  );

  const marcarEnviado = async (a) => {
    const ref = prompt(
      `¿Correo de traspaso ENVIADO para ${a.folio}?\nReferencia (opcional, ej. correlativo del traspaso):`,
      ''
    );
    if (ref === null) return;
    try {
      const res = await correoEnviado.mutateAsync({
        accionId: a.id,
        referencia: ref.trim() || null
      });
      toast.success(`${a.folio} resuelta — ${res.resolucion}`);
    } catch (e) {
      toast.error(e.message || 'Error al marcar el correo');
    }
  };

  return (
    <div className="space-y-6 q-fade-up">
      {/* Bloque 1: Calidad → Bodega */}
      <section className="rounded-3xl border border-emerald-200/80 bg-white p-5 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-600">
              <FolderOpen size={19} />
            </div>
            <div>
              <h3 className="font-black text-slate-900 text-sm sm:text-base flex items-center gap-2">
                Derivaciones de Calidad a Bodega
                <span className="rounded-full bg-emerald-600 px-2.5 py-0.5 text-[11px] font-black text-white">
                  {solicitudesCalidad.length}
                </span>
              </h3>
              <p className="text-xs text-slate-500">
                Ajustes, bajas, transitorios y reacondicionamientos abiertos desde Calidad.
              </p>
            </div>
          </div>
        </div>

        {solicitudesCalidad.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/50 py-8 text-center">
            <CheckCircle2 size={28} className="mx-auto text-emerald-400 mb-2" />
            <p className="text-sm font-bold text-slate-500">
              Sin derivaciones pendientes desde Calidad
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5 q-stagger">
            {solicitudesCalidad.map((a) => {
              const meta = ESTADO_ACCION_META[a.estado] || {};
              return (
                <article
                  key={a.id}
                  className="q-card-premium rounded-2xl border border-slate-200 bg-white p-4 flex flex-col justify-between gap-3"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <span className="q-folio-chip">{a.folio}</span>
                      <div className="flex items-center gap-1">
                        {a.prioridad === 'URGENTE' && (
                          <span className="inline-flex items-center gap-0.5 rounded-md border border-rose-200 bg-rose-50 px-1.5 py-0.5 text-[9px] font-black uppercase text-rose-700">
                            <AlertTriangle size={10} /> Urgente
                          </span>
                        )}
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[9px] font-black uppercase ${meta.cls}`}
                        >
                          {meta.label || a.estado}
                        </span>
                      </div>
                    </div>
                    <p className="font-mono font-black text-sm text-slate-900 flex items-center gap-1.5">
                      <Package size={14} className="text-orange-500 shrink-0" />
                      {a.codigo_producto}
                    </p>
                    <p className="text-xs text-slate-500 line-clamp-2 mt-0.5">
                      {a.producto || 'Sin descripción'}
                    </p>
                    <div className="flex flex-wrap gap-1.5 mt-2.5">
                      <span className="rounded-md border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[10px] font-black text-indigo-700">
                        {TIPO_LABEL[a.tipo_accion] || a.tipo_accion}
                      </span>
                      {a.dictamen && (
                        <span
                          className={`rounded-md border px-2 py-0.5 text-[10px] font-black ${DICTAMEN_CLS[a.dictamen] || 'bg-slate-100 text-slate-600 border-slate-200'}`}
                        >
                          {a.dictamen}
                        </span>
                      )}
                      {a.bodega_destino && (
                        <span className="rounded-md border border-slate-200 bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-700">
                          Destino: {a.bodega_destino}
                        </span>
                      )}
                    </div>
                    <div className="mt-2.5 flex flex-wrap gap-x-3 gap-y-1 text-[11px] font-semibold text-slate-500">
                      <span>Partida: {a.partida || '—'}</span>
                      <span>Ubic.: {a.ubicacion || '—'}</span>
                      <span>Cant.: {a.cantidad ?? '—'}</span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 pt-2.5 border-t border-slate-100">
                    <button
                      type="button"
                      onClick={() =>
                        onCrearDesdeSolicitud({
                          sku: a.codigo_producto,
                          descripcion: a.producto || '',
                          um: 'UNI',
                          lotes: [
                            {
                              cantidad: String(a.cantidad || 1),
                              partida: a.partida || '',
                              serie: ''
                            }
                          ],
                          origen: a.ubicacion || '21 DISPONIBLE',
                          destino: a.bodega_destino || '99 BAJA',
                          folder: 'CALIDAD TRAZABILIDAD',
                          asunto: `Traspaso Calidad ${a.folio} · ${a.codigo_producto}`
                        })
                      }
                      className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-orange-600 hover:bg-orange-700 px-3 py-2 text-[11px] font-black text-white shadow-sm"
                    >
                      <ArrowLeftRight size={13} /> Crear traspaso
                    </button>
                    {puedeActuar(a) && (
                      <button
                        type="button"
                        onClick={() => marcarEnviado(a)}
                        disabled={correoEnviado.isPending}
                        className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 hover:bg-emerald-700 px-2.5 py-2 text-[11px] font-black text-white disabled:opacity-50"
                        title="Marcar correo enviado y cerrar acción en Calidad"
                      >
                        <MailCheck size={13} /> Listo
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setTraza(a)}
                      className="rounded-xl border border-slate-200 px-2.5 py-2 text-[11px] font-bold text-slate-600 hover:bg-slate-50"
                      title="Ver trazabilidad"
                    >
                      <GitBranch size={13} />
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Bloque 2: Postventa Resuelto → Listo para Traspaso */}
      <section className="rounded-3xl border border-violet-200/80 bg-white p-5 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-violet-50 border border-violet-200 flex items-center justify-center text-violet-600">
              <Wrench size={19} />
            </div>
            <div>
              <h3 className="font-black text-slate-900 text-sm sm:text-base flex items-center gap-2">
                Postventa Resuelto · Listo para Traspaso
                <span className="rounded-full bg-violet-600 px-2.5 py-0.5 text-[11px] font-black text-white">
                  {accionesPvResueltas.length + pvResueltos.length}
                </span>
              </h3>
              <p className="text-xs text-slate-500">
                Tareas y tickets de Calidad resueltos por Postventa. Inventario recibe notificación
                automática al cerrarse.
              </p>
            </div>
          </div>
        </div>

        {accionesPvResueltas.length === 0 && pvResueltos.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/50 py-8 text-center">
            <Inbox size={28} className="mx-auto text-slate-300 mb-2" />
            <p className="text-sm font-bold text-slate-500">
              No hay casos de Calidad resueltos recientemente en Postventa
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto rounded-2xl border border-slate-200/80">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50/90 border-b border-slate-200 text-[10px] font-black uppercase tracking-wider text-slate-500">
                  <th className="py-2.5 px-4">Origen / Folio</th>
                  <th className="py-2.5 px-3">SKU / Equipo</th>
                  <th className="py-2.5 px-3">Resolución / Cliente</th>
                  <th className="py-2.5 px-3">Fecha</th>
                  <th className="py-2.5 px-4 text-right">Acción</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {accionesPvResueltas.map((a) => (
                  <tr key={`acc-${a.id}`} className="q-table-row hover:bg-violet-50/40">
                    <td className="py-2.5 px-4 whitespace-nowrap">
                      <span className="q-folio-chip">{a.folio}</span>
                      <span className="ml-1.5 rounded-md bg-violet-100 px-1.5 py-0.5 text-[9px] font-black text-violet-700">
                        ACC PV
                      </span>
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="font-mono font-black text-slate-900">{a.codigo_producto}</div>
                      <div className="text-[11px] text-slate-500 line-clamp-1">{a.producto}</div>
                    </td>
                    <td className="py-2.5 px-3 max-w-[260px]">
                      <div className="text-slate-700 line-clamp-2">
                        {a.resolucion || 'Resuelta por Postventa'}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap text-slate-400 tabular-nums">
                      {a.resuelto_en
                        ? new Date(a.resuelto_en).toLocaleDateString('es-CL')
                        : '—'}
                    </td>
                    <td className="py-2.5 px-4 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() =>
                          onCrearDesdeSolicitud({
                            sku: a.codigo_producto,
                            descripcion: a.producto || '',
                            um: 'UNI',
                            lotes: [
                              {
                                cantidad: String(a.cantidad || 1),
                                partida: a.partida || '',
                                serie: ''
                              }
                            ],
                            origen: '8 POSTVENTA',
                            destino: a.bodega_destino || '21 DISPONIBLE',
                            folder: 'POSTVENTA RESUELTO',
                            asunto: `Traspaso Postventa ${a.folio} · ${a.codigo_producto}`
                          })
                        }
                        className="inline-flex items-center gap-1 rounded-lg bg-violet-600 hover:bg-violet-700 px-2.5 py-1.5 text-[11px] font-black text-white"
                      >
                        <ArrowLeftRight size={12} /> Crear traspaso
                      </button>
                    </td>
                  </tr>
                ))}
                {pvResueltos.map((t) => (
                  <tr key={`pv-${t.id}`} className="q-table-row hover:bg-violet-50/40">
                    <td className="py-2.5 px-4 whitespace-nowrap">
                      <span className="q-folio-chip">{t.folio_tipo || t.numero}</span>
                      {t.accion_folio && (
                        <span className="ml-1.5 text-[10px] font-mono font-bold text-slate-500">
                          ({t.accion_folio})
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="font-bold text-slate-900 line-clamp-1">
                        {t.equipo_modelo || 'Equipo Postventa'}
                      </div>
                      <div className="text-[11px] text-slate-400">{t.estado}</div>
                    </td>
                    <td className="py-2.5 px-3 max-w-[260px]">
                      <div className="font-semibold text-slate-700 line-clamp-1">
                        {t.cliente || 'Sin cliente'}
                      </div>
                      {t.diagnostico && (
                        <div className="text-[11px] text-slate-400 line-clamp-1">
                          {t.diagnostico}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap text-slate-400 tabular-nums">
                      {t.fecha_cierre ||
                        (t.updated_at ? new Date(t.updated_at).toLocaleDateString('es-CL') : '—')}
                    </td>
                    <td className="py-2.5 px-4 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() =>
                          onCrearDesdeSolicitud({
                            sku: '',
                            descripcion: t.equipo_modelo || '',
                            um: 'UNI',
                            lotes: [{ cantidad: '1', partida: '', serie: '' }],
                            origen: '8 POSTVENTA',
                            destino: '21 DISPONIBLE',
                            folder: 'POSTVENTA RESUELTO',
                            asunto: `Traspaso Ticket ${t.folio_tipo || t.numero}${t.accion_folio ? ` (${t.accion_folio})` : ''}`
                          })
                        }
                        className="inline-flex items-center gap-1 rounded-lg bg-violet-600 hover:bg-violet-700 px-2.5 py-1.5 text-[11px] font-black text-white"
                      >
                        <ArrowLeftRight size={12} /> Crear traspaso
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {traza && (
        <TrazabilidadModal
          codigo={traza.codigo_producto}
          partida={traza.partida}
          ubicacion={traza.ubicacion}
          producto={traza.producto}
          onClose={() => setTraza(null)}
        />
      )}
    </div>
  );
}

// ── Componente Principal: Traspasos y Ajustes Premium ───────────────────────
const Traspasos = () => {
  const { user } = useAuth();
  const isAdmin = user?.rol === 'ADMIN' || user?.es_admin_delegado;
  const { data: syncData, isLoading } = useTraspasosSync();
  const saveSync = useSaveTraspasosSync();
  const { data: catalogo = [] } = useTraspasosCatalogo();
  const { data: accionesCalidad = [] } = useAccionesCalidad();
  const { data: pvResueltos = [] } = usePostventaCalidadResueltos();

  useRealtimeTable('tms_emil_sync', ['traspasos_sync'], { debounceMs: 500 });

  const allTraspasos = useMemo(() => syncData?.traspasos || [], [syncData]);
  const allAjustes = useMemo(() => syncData?.ajustes || [], [syncData]);

  const traspasosActivos = useMemo(
    () => allTraspasos.filter((x) => !x.archivedYear),
    [allTraspasos]
  );
  const ajustesActivos = useMemo(() => allAjustes.filter((x) => !x.archivedYear), [allAjustes]);
  const traspasosArchivo = useMemo(
    () => allTraspasos.filter((x) => Boolean(x.archivedYear)),
    [allTraspasos]
  );
  const ajustesArchivo = useMemo(
    () => allAjustes.filter((x) => Boolean(x.archivedYear)),
    [allAjustes]
  );

  const [activeTab, setActiveTab] = useState('traspasos'); // 'traspasos' | 'ajustes' | 'transversal' | 'archivo_2026'
  const [archivoTipo, setArchivoTipo] = useState('traspasos'); // 'traspasos' | 'ajustes'
  const [groupBy, setGroupBy] = useState('dia'); // 'dia' | 'semana' | 'carpeta'
  const [query, setQuery] = useState('');
  const [estadoFilter, setEstadoFilter] = useState('TODOS');
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [collapsedGroups, setCollapsedGroups] = useState(() => new Set());
  const [modalRegistro, setModalRegistro] = useState(null); // null | { moduleType, initial }
  const [modalMail, setModalMail] = useState(null);

  const isArchivo = activeTab === 'archivo_2026';
  const effectiveModule = isArchivo ? archivoTipo : activeTab === 'ajustes' ? 'ajustes' : 'traspasos';
  const isTras = effectiveModule === 'traspasos';
  const currentList = isArchivo
    ? archivoTipo === 'traspasos'
      ? traspasosArchivo
      : ajustesArchivo
    : activeTab === 'ajustes'
      ? ajustesActivos
      : traspasosActivos;

  const transversalCount = useMemo(() => {
    const cal = accionesCalidad.filter(
      (a) =>
        TIPOS_BODEGA.has(a.tipo_accion) && (a.estado === 'PENDIENTE' || a.estado === 'EN_PROCESO')
    ).length;
    const pvAcc = accionesCalidad.filter(
      (a) =>
        String(a.area_responsable || '').toUpperCase() === 'POSTVENTA' && a.estado === 'RESUELTA'
    ).length;
    return cal + pvAcc + pvResueltos.length;
  }, [accionesCalidad, pvResueltos]);

  const kpis = useMemo(() => {
    const src = currentList;
    return {
      total: src.length,
      pendiente: src.filter((x) => (x.estado || 'PENDIENTE') === 'PENDIENTE').length,
      revisar: src.filter((x) => x.estado === 'REVISAR').length,
      enviado: src.filter((x) => x.estado === 'ENVIADO').length
    };
  }, [currentList]);

  const folders = useMemo(() => {
    const set = new Set(['CALIDAD TRAZABILIDAD', 'POSTVENTA RESUELTO', 'BD SAN FRANCISCO']);
    for (const r of [...allTraspasos, ...allAjustes]) {
      if (r.folder) set.add(r.folder);
    }
    return [...set].sort((a, b) => a.localeCompare(b, 'es'));
  }, [allTraspasos, allAjustes]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return currentList
      .filter((it) => {
        const st = it.estado || 'PENDIENTE';
        if (estadoFilter !== 'TODOS' && st !== estadoFilter) return false;
        if (!q) return true;
        const lotesTxt = lotesOf(it)
          .map((l) => `${l.partida || ''} ${l.serie || ''}`)
          .join(' ');
        const hay = [
          it.sku,
          it.descripcion,
          it.origen,
          it.destino,
          it.folder,
          it.asunto,
          it.obs,
          it.destSku,
          lotesTxt
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        return hay.includes(q);
      })
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  }, [currentList, query, estadoFilter]);

  const groups = useMemo(
    () => groupRecordsByPeriod(filtered, groupBy, 'createdAt'),
    [filtered, groupBy]
  );

  const persistList = async (moduleType, nextFullList, successMsg) => {
    try {
      await saveSync.mutateAsync({
        traspasos: moduleType === 'traspasos' ? nextFullList : allTraspasos,
        ajustes: moduleType === 'ajustes' ? nextFullList : allAjustes
      });
      if (successMsg) toast.success(successMsg);
    } catch (e) {
      toast.error(e.message || 'No se pudo guardar en Supabase');
    }
  };

  const handleSaveRegistro = async (rec) => {
    const targetMod = modalRegistro.moduleType;
    const baseFullList = targetMod === 'traspasos' ? allTraspasos : allAjustes;
    const now = Date.now();
    let next;
    if (modalRegistro.initial?.id) {
      next = baseFullList.map((x) => {
        if (x.id !== modalRegistro.initial.id) return x;
        const estadoChanged = x.estado !== rec.estado;
        return { ...x, ...rec, estadoAt: estadoChanged ? now : x.estadoAt || now };
      });
    } else {
      next = [{ id: uid(), createdAt: now, estadoAt: now, ...rec }, ...baseFullList];
    }
    await persistList(
      targetMod,
      next,
      modalRegistro.initial?.id ? 'Registro actualizado' : 'Registro agregado'
    );
    setModalRegistro(null);
    if (activeTab === 'transversal' || activeTab === 'archivo_2026') setActiveTab(targetMod);
  };

  const cycleEstado = async (item) => {
    const targetMod = effectiveModule;
    const baseFullList = targetMod === 'traspasos' ? allTraspasos : allAjustes;
    const cur = item.estado || 'PENDIENTE';
    const nextSt = ESTADOS_TRASPASO[(ESTADOS_TRASPASO.indexOf(cur) + 1) % ESTADOS_TRASPASO.length];
    const now = Date.now();
    const next = baseFullList.map((x) =>
      x.id === item.id ? { ...x, estado: nextSt, estadoAt: now } : x
    );
    await persistList(
      targetMod,
      next,
      `${item.sku} → ${ESTADO_TRASPASO_META[nextSt].label}`
    );
  };

  const markIdsSent = async (ids) => {
    const targetMod = effectiveModule;
    const baseFullList = targetMod === 'traspasos' ? allTraspasos : allAjustes;
    const idSet = new Set(ids);
    const now = Date.now();
    const next = baseFullList.map((x) =>
      idSet.has(x.id) ? { ...x, estado: 'ENVIADO', estadoAt: now } : x
    );
    await persistList(targetMod, next, `${ids.length} registro(s) marcados como Enviado`);
    setSelectedIds(new Set());
  };

  const restoreArchivedItem = async (item) => {
    if (!isAdmin) return;
    const targetMod = effectiveModule;
    const baseFullList = targetMod === 'traspasos' ? allTraspasos : allAjustes;
    const next = baseFullList.map((x) => {
      if (x.id !== item.id) return x;
      const copy = { ...x };
      delete copy.archivedYear;
      return copy;
    });
    await persistList(targetMod, next, `${item.sku} restaurado a activos`);
  };

  const deleteItem = async (item) => {
    if (!confirm(`¿Eliminar registro ${item.sku}?`)) return;
    const targetMod = effectiveModule;
    const baseFullList = targetMod === 'traspasos' ? allTraspasos : allAjustes;
    const next = baseFullList.filter((x) => x.id !== item.id);
    await persistList(targetMod, next, 'Registro eliminado');
    setSelectedIds((prev) => {
      const s = new Set(prev);
      s.delete(item.id);
      return s;
    });
  };

  const toggleSelect = (id) => {
    setSelectedIds((prev) => {
      const s = new Set(prev);
      if (s.has(id)) s.delete(id);
      else s.add(id);
      return s;
    });
  };

  const toggleSelectGroup = (items) => {
    const allSelected = items.every((i) => selectedIds.has(i.id));
    setSelectedIds((prev) => {
      const s = new Set(prev);
      for (const i of items) {
        if (allSelected) s.delete(i.id);
        else s.add(i.id);
      }
      return s;
    });
  };

  const toggleCollapseGroup = (key) => {
    setCollapsedGroups((prev) => {
      const s = new Set(prev);
      if (s.has(key)) s.delete(key);
      else s.add(key);
      return s;
    });
  };

  const openMailFor = (rows) => {
    if (!rows.length) {
      toast.info('Selecciona al menos un registro para generar el correo.');
      return;
    }
    setModalMail(buildTraspasoEmail(rows, effectiveModule));
  };

  const handleExportExcel = () => {
    if (!isAdmin) {
      toast.error('Solo administradores pueden descargar Excel en este módulo.');
      return;
    }
    exportTraspasosExcel(filtered, effectiveModule);
  };

  return (
    <div className="min-h-screen bg-slate-50 p-3 sm:p-6 space-y-4 text-slate-700">
      {/* ── BARRA SUPERIOR COMPACTA Y LIMPIA ── */}
      <div className="rounded-2xl border border-slate-200/90 bg-white px-4 sm:px-5 py-3.5 shadow-sm flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-orange-50 border border-orange-200/80 flex items-center justify-center text-orange-600 shrink-0">
            <ArrowLeftRight size={19} />
          </div>
          <div>
            <h1 className="text-lg sm:text-xl font-black text-slate-900 tracking-tight leading-tight">
              Traspasos y <span className="text-orange-600">Ajustes</span>
            </h1>
            <div className="flex flex-wrap items-center gap-1.5 mt-0.5 text-[11px] font-bold">
              <span className="rounded-md bg-amber-50 border border-amber-200/80 px-2 py-0.5 text-amber-700 tabular-nums">
                Pendientes: <strong>{kpis.pendiente}</strong>
              </span>
              <span className="rounded-md bg-sky-50 border border-sky-200/80 px-2 py-0.5 text-sky-700 tabular-nums">
                Revisar: <strong>{kpis.revisar}</strong>
              </span>
              <span className="rounded-md bg-emerald-50 border border-emerald-200/80 px-2 py-0.5 text-emerald-700 tabular-nums">
                Enviados: <strong>{kpis.enviado}</strong>
              </span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() =>
              setModalRegistro({
                moduleType: effectiveModule,
                initial: null
              })
            }
            className="inline-flex items-center gap-1.5 rounded-xl bg-orange-600 hover:bg-orange-700 px-3.5 py-2 text-xs font-black text-white shadow-sm transition-all active:scale-95"
          >
            <Plus size={15} />
            {effectiveModule === 'ajustes' ? 'Nuevo Ajuste' : 'Nuevo Traspaso'}
          </button>
          {isAdmin && activeTab !== 'transversal' && (
            <button
              type="button"
              onClick={handleExportExcel}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 px-3 py-2 text-xs font-bold text-slate-700 shadow-sm transition-colors"
              title="Descargar Excel (solo administradores)"
            >
              <Download size={14} className="text-emerald-600" /> Excel
            </button>
          )}
        </div>
      </div>

      {/* ── MENÚ DE PESTAÑAS PRINCIPAL ── */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/90 bg-white p-2 shadow-sm">
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            {
              id: 'traspasos',
              label: 'Traspasos',
              icon: ArrowLeftRight,
              count: traspasosActivos.length
            },
            {
              id: 'ajustes',
              label: 'Ajustes',
              icon: SlidersHorizontal,
              count: ajustesActivos.length
            },
            {
              id: 'transversal',
              label: 'Calidad & Postventa',
              icon: Sparkles,
              count: transversalCount
            },
            {
              id: 'archivo_2026',
              label: 'Archivo 2026',
              icon: Archive,
              count: traspasosArchivo.length + ajustesArchivo.length
            }
          ].map(({ id, label, icon: Icon, count }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setActiveTab(id);
                  setSelectedIds(new Set());
                }}
                className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-black transition-all ${
                  active
                    ? 'bg-slate-900 text-white shadow-sm'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                <Icon size={14} className={active ? 'text-orange-400' : 'text-slate-400'} />
                {label}
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-black tabular-nums ${
                    active ? 'bg-white/15 text-white' : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        {activeTab !== 'transversal' && (
          <div className="flex flex-wrap items-center gap-2">
            {isArchivo && (
              <div className="inline-flex items-center rounded-xl bg-amber-50 border border-amber-200/80 p-1">
                <button
                  type="button"
                  onClick={() => {
                    setArchivoTipo('traspasos');
                    setSelectedIds(new Set());
                  }}
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-black transition-all ${
                    archivoTipo === 'traspasos'
                      ? 'bg-white text-amber-900 shadow-sm'
                      : 'text-amber-700 hover:text-amber-900'
                  }`}
                >
                  Traspasos ({traspasosArchivo.length})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setArchivoTipo('ajustes');
                    setSelectedIds(new Set());
                  }}
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-black transition-all ${
                    archivoTipo === 'ajustes'
                      ? 'bg-white text-amber-900 shadow-sm'
                      : 'text-amber-700 hover:text-amber-900'
                  }`}
                >
                  Ajustes ({ajustesArchivo.length})
                </button>
              </div>
            )}

            <div className="inline-flex items-center rounded-xl bg-slate-100 p-1">
              {[
                { id: 'dia', label: 'Por Día', icon: CalendarDays },
                { id: 'semana', label: 'Por Semana', icon: CalendarRange },
                { id: 'carpeta', label: 'Por Carpeta', icon: FolderOpen }
              ].map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setGroupBy(id)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition-all ${
                    groupBy === id
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-500 hover:text-slate-700'
                  }`}
                >
                  <Icon size={13} /> {label}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* ── CONTENIDO PRINCIPAL ── */}
      {activeTab === 'transversal' ? (
        <BandejaTransversal
          onCrearDesdeSolicitud={(prefill) =>
            setModalRegistro({ moduleType: 'traspasos', initial: prefill })
          }
        />
      ) : (
        <div className="space-y-4 q-fade-up">
          {/* Barra de búsqueda + filtros + acciones de selección */}
          <div className="rounded-2xl border border-slate-200/90 bg-white p-3.5 shadow-sm flex flex-col lg:flex-row lg:items-center gap-3">
            <label className="flex min-w-0 flex-1 items-center gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 focus-within:border-orange-400 focus-within:bg-white transition-colors">
              <Search size={15} className="shrink-0 text-slate-400" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Buscar SKU, descripción, partida, serie, bodega, carpeta o asunto…"
                className="min-w-0 flex-1 bg-transparent text-xs font-medium text-slate-800 outline-none placeholder:text-slate-400"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  className="text-slate-400 hover:text-slate-600"
                >
                  <X size={14} />
                </button>
              )}
            </label>

            <div className="flex flex-wrap items-center gap-1.5">
              {['TODOS', ...ESTADOS_TRASPASO].map((st) => {
                const active = estadoFilter === st;
                return (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setEstadoFilter(st)}
                    className={`rounded-xl px-3 py-1.5 text-[11px] font-black transition-all ${
                      active
                        ? 'bg-orange-600 text-white shadow-sm'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    {st === 'TODOS' ? 'Todos' : ESTADO_TRASPASO_META[st].label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Barra de acciones masivas si hay selección */}
          {selectedIds.size > 0 && (
            <div className="rounded-2xl border border-orange-200 bg-orange-50/90 px-4 py-3 flex flex-wrap items-center justify-between gap-3 shadow-sm">
              <span className="text-xs font-black text-orange-900">
                {selectedIds.size} registro(s) seleccionado(s)
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => openMailFor(filtered.filter((r) => selectedIds.has(r.id)))}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 px-3.5 py-2 text-xs font-black text-white shadow-sm"
                >
                  <Mail size={14} /> Generar correo ({selectedIds.size})
                </button>
                <button
                  type="button"
                  onClick={() => markIdsSent([...selectedIds])}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 px-3.5 py-2 text-xs font-black text-white shadow-sm"
                >
                  <MailCheck size={14} /> Marcar Enviado
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedIds(new Set())}
                  className="rounded-xl border border-orange-200 bg-white px-3 py-2 text-xs font-bold text-orange-700 hover:bg-orange-100"
                >
                  Limpiar
                </button>
              </div>
            </div>
          )}

          {/* Lista agrupada por Día / Semana / Carpeta */}
          {isLoading ? (
            <div className="flex justify-center py-16">
              <Loader2 size={28} className="animate-spin text-orange-500" />
            </div>
          ) : groups.length === 0 ? (
            <div className="rounded-3xl border border-dashed border-slate-200 bg-white py-14 text-center space-y-2">
              <Layers size={32} className="mx-auto text-slate-300" />
              <p className="text-sm font-black text-slate-500">
                Sin registros que coincidan con el filtro
              </p>
              <p className="text-xs text-slate-400">
                Crea un nuevo registro o cambia los filtros de búsqueda.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {groups.map((grp) => {
                const collapsed = collapsedGroups.has(grp.key);
                const pendCount = grp.items.filter(
                  (i) => (i.estado || 'PENDIENTE') === 'PENDIENTE'
                ).length;
                const envCount = grp.items.filter((i) => i.estado === 'ENVIADO').length;
                const allGrpSel =
                  grp.items.length > 0 && grp.items.every((i) => selectedIds.has(i.id));

                return (
                  <section
                    key={grp.key}
                    className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-sm"
                  >
                    {/* Cabecera del grupo (Día / Semana / Carpeta) */}
                    <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50/90 px-4 py-3 border-b border-slate-200/80">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <input
                          type="checkbox"
                          checked={allGrpSel}
                          onChange={() => toggleSelectGroup(grp.items)}
                          className="rounded border-slate-300 text-orange-600 cursor-pointer"
                          title="Seleccionar todo este grupo"
                        />
                        <button
                          type="button"
                          onClick={() => toggleCollapseGroup(grp.key)}
                          className="flex items-center gap-2 text-left min-w-0"
                        >
                          {collapsed ? (
                            <ChevronRight size={16} className="text-slate-400 shrink-0" />
                          ) : (
                            <ChevronDown size={16} className="text-slate-400 shrink-0" />
                          )}
                          <span className="font-black text-sm text-slate-900 truncate">
                            {grp.label}
                          </span>
                          {grp.sublabel && (
                            <span className="hidden sm:inline text-xs font-semibold text-slate-400">
                              · {grp.sublabel}
                            </span>
                          )}
                        </button>
                      </div>

                      <div className="flex items-center gap-2 text-[11px] font-bold">
                        {pendCount > 0 && (
                          <span className="rounded-lg bg-amber-50 border border-amber-200 px-2 py-0.5 text-amber-700 tabular-nums">
                            {pendCount} pend.
                          </span>
                        )}
                        {envCount > 0 && (
                          <span className="rounded-lg bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-emerald-700 tabular-nums">
                            {envCount} env.
                          </span>
                        )}
                        <span className="rounded-lg bg-slate-200/70 px-2 py-0.5 text-slate-700 tabular-nums">
                          {grp.items.length}
                        </span>
                        <button
                          type="button"
                          onClick={() => openMailFor(grp.items)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white hover:bg-orange-50 hover:border-orange-200 hover:text-orange-700 px-2 py-0.5 text-[11px] font-bold text-slate-600 transition-colors"
                          title="Generar correo con todos los registros de este grupo"
                        >
                          <Mail size={11} /> Correo grupo
                        </button>
                      </div>
                    </div>

                    {/* Tabla del grupo */}
                    {!collapsed && (
                      <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse text-xs">
                          <thead>
                            <tr className="border-b border-slate-100 text-[10px] font-black uppercase tracking-wider text-slate-400">
                              <th className="py-2.5 pl-4 pr-2 w-8" />
                              <th className="py-2.5 px-2">Estado</th>
                              <th className="py-2.5 px-3">SKU / Producto</th>
                              <th className="py-2.5 px-3">Cant. / Partidas</th>
                              <th className="py-2.5 px-3">
                                {isTras ? 'Origen → Destino' : 'Acción / Destino'}
                              </th>
                              <th className="py-2.5 px-3">Hora</th>
                              <th className="py-2.5 px-4 text-right">Acciones</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {grp.items.map((it) => {
                              const st = it.estado || 'PENDIENTE';
                              const stMeta = ESTADO_TRASPASO_META[st] || ESTADO_TRASPASO_META.PENDIENTE;
                              const lotes = lotesOf(it);
                              const qty = totalCantidad(it);
                              const checked = selectedIds.has(it.id);

                              return (
                                <tr
                                  key={it.id}
                                  className={`q-table-row transition-colors ${checked ? 'bg-orange-50/50' : 'hover:bg-slate-50/80'}`}
                                >
                                  <td className="py-3 pl-4 pr-2 align-top">
                                    <input
                                      type="checkbox"
                                      checked={checked}
                                      onChange={() => toggleSelect(it.id)}
                                      className="rounded border-slate-300 text-orange-600 cursor-pointer mt-0.5"
                                    />
                                  </td>
                                  <td className="py-3 px-2 align-top whitespace-nowrap">
                                    <button
                                      type="button"
                                      onClick={() => cycleEstado(it)}
                                      title="Clic para avanzar estado"
                                      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[10px] font-black uppercase tracking-wider transition-transform active:scale-95 ${stMeta.cls}`}
                                    >
                                      <span className={`w-1.5 h-1.5 rounded-full ${stMeta.dot}`} />
                                      {stMeta.label}
                                    </button>
                                  </td>
                                  <td className="py-3 px-3 align-top max-w-[280px]">
                                    <div className="flex items-center gap-1.5 flex-wrap">
                                      <span className="font-mono font-black text-slate-900">
                                        {it.sku}
                                      </span>
                                      {it.folder && (
                                        <span className="rounded-md bg-slate-100 border border-slate-200 px-1.5 py-0.5 text-[9px] font-bold text-slate-600">
                                          {it.folder}
                                        </span>
                                      )}
                                    </div>
                                    <p className="text-[11px] text-slate-500 line-clamp-1 mt-0.5">
                                      {it.descripcion}
                                    </p>
                                  </td>
                                  <td className="py-3 px-3 align-top whitespace-nowrap">
                                    <div className="font-black text-slate-900 tabular-nums">
                                      {qty}{' '}
                                      <span className="text-[10px] font-bold text-slate-400">
                                        {it.um || 'UNI'}
                                      </span>
                                    </div>
                                    <div className="flex flex-wrap gap-1 mt-0.5">
                                      {lotes.slice(0, 2).map((l, idx) =>
                                        l.partida || l.serie ? (
                                          <span
                                            key={idx}
                                            className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-mono text-slate-600"
                                          >
                                            {l.partida || l.serie}
                                          </span>
                                        ) : null
                                      )}
                                      {lotes.length > 2 && (
                                        <span className="text-[10px] font-bold text-slate-400">
                                          +{lotes.length - 2}
                                        </span>
                                      )}
                                    </div>
                                  </td>
                                  <td className="py-3 px-3 align-top">
                                    {isTras ? (
                                      <div className="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-700 flex-wrap">
                                        <span className="rounded-md bg-slate-100 px-2 py-0.5">
                                          {it.origen || '—'}
                                        </span>
                                        <ArrowRight size={12} className="text-orange-500 shrink-0" />
                                        <span className="rounded-md bg-orange-50 border border-orange-200 px-2 py-0.5 text-orange-800">
                                          {it.destino || '—'}
                                        </span>
                                      </div>
                                    ) : (
                                      <div className="space-y-0.5">
                                        <span
                                          className={`inline-block rounded-md px-2 py-0.5 text-[10px] font-black ${
                                            it.accion === 'DESCONTAR'
                                              ? 'bg-rose-50 text-rose-700 border border-rose-200'
                                              : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                          }`}
                                        >
                                          {it.accion || 'SUMAR'}
                                        </span>
                                        {it.destSku && (
                                          <div className="text-[10px] font-mono font-bold text-indigo-700">
                                            → {it.destSku}
                                          </div>
                                        )}
                                        {it.obs && (
                                          <div className="text-[10px] italic text-slate-400 line-clamp-1 max-w-[180px]">
                                            {it.obs}
                                          </div>
                                        )}
                                      </div>
                                    )}
                                  </td>
                                  <td className="py-3 px-3 align-top whitespace-nowrap text-[11px] text-slate-400 tabular-nums">
                                    {it.createdAt
                                      ? new Date(it.createdAt).toLocaleTimeString('es-CL', {
                                          hour: '2-digit',
                                          minute: '2-digit'
                                        })
                                      : '—'}
                                  </td>
                                  <td className="py-3 px-4 align-top whitespace-nowrap text-right">
                                    <div className="inline-flex items-center gap-1">
                                      <button
                                        type="button"
                                        onClick={() => openMailFor([it])}
                                        title="Generar correo"
                                        className="rounded-lg p-1.5 text-slate-400 hover:bg-emerald-50 hover:text-emerald-700 transition-colors"
                                      >
                                        <Mail size={14} />
                                      </button>
                                      {isArchivo && isAdmin && (
                                        <button
                                          type="button"
                                          onClick={() => restoreArchivedItem(it)}
                                          title="Restaurar a activos (admin)"
                                          className="rounded-lg p-1.5 text-amber-500 hover:bg-amber-50 hover:text-amber-700 transition-colors"
                                        >
                                          <RotateCcw size={14} />
                                        </button>
                                      )}
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setModalRegistro({
                                            moduleType: effectiveModule,
                                            initial: it
                                          })
                                        }
                                        title="Editar"
                                        className="rounded-lg p-1.5 text-slate-400 hover:bg-orange-50 hover:text-orange-600 transition-colors"
                                      >
                                        <Edit3 size={14} />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => deleteItem(it)}
                                        title="Eliminar"
                                        className="rounded-lg p-1.5 text-slate-300 hover:bg-rose-50 hover:text-rose-600 transition-colors"
                                      >
                                        <Trash2 size={14} />
                                      </button>
                                    </div>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </section>
                );
              })}
            </div>
          )}
        </div>
      )}

      {modalRegistro && (
        <RegistroModal
          moduleType={modalRegistro.moduleType}
          initial={modalRegistro.initial}
          catalogo={catalogo}
          folders={folders}
          saving={saveSync.isPending}
          onSave={handleSaveRegistro}
          onClose={() => setModalRegistro(null)}
        />
      )}

      {modalMail && (
        <CorreoModal
          mail={modalMail}
          onMarkSent={markIdsSent}
          onClose={() => setModalMail(null)}
        />
      )}
    </div>
  );
};

export default Traspasos;
