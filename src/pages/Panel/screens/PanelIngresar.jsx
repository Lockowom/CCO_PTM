import { memo, useState, useMemo, useEffect, useLayoutEffect, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import gsap from 'gsap';
import {
  Save,
  Search,
  Loader2,
  Truck,
  Sparkles,
  AlertTriangle,
  UploadCloud,
  FileSpreadsheet,
  MapPinned,
  LockKeyhole,
  RefreshCcw,
  Undo2,
  X,
  LayoutList,
  LayoutGrid,
  Kanban,
  ArrowRight,
  Trash2
} from 'lucide-react';
import { useAuth } from '../../../context/AuthContext';
import PanelModal from '../PanelModal';
import {
  CANALES,
  ESTADOS_ACTIVOS,
  TIPOS_DESPACHO,
  ACCENT,
  colorFor,
  listaActivas,
  buscarOperaciones,
  opciones,
  lookup,
  lookupById,
  guardar,
  eliminar,
  exportarOperaciones,
  esClienteOrange,
  lookupOrangeAssociation,
  INCIDENCIAS_NV,
  ESTADOS_INCIDENCIA,
  SHIPPING_SUBESTADOS,
  buscarOperacionesUltraLocal,
  fusionarResultadosBusqueda,
  listarSolicitudesReapertura,
  solicitarReapertura,
  gestionarPausaShipping,
  reportarIncidenciaArmado,
  corregirEstadoAShipping,
  puedeEditarOperacion,
  puedeCambiarEstadoOperacion
} from '../ingresar/ingresarService';
import { estadosDisponibles, siguienteEstadoPermitido } from '../ingresar/estados';
import { fetchVendedores } from '../config/configService';
import { exportToExcel } from '../../../lib/exportExcel';
import FormNV from '../ingresar/components/FormNV';
import FacturaClpInput from '../ingresar/components/FacturaClpInput';
import OrangeAsociada from '../ingresar/components/OrangeAsociada';
import CanalBadge from '../ingresar/components/CanalBadge';
import EntregaIncompletaModal from '../ingresar/components/EntregaIncompletaModal';
import PillNavEstado from '../ingresar/components/PillNavEstado';
import FiltroTiposNV from '../ingresar/components/FiltroTiposNV';
import Toast from '../ingresar/components/Toast';
import InformeDiarioNV from '../ingresar/components/InformeDiarioNV';
import {
  computeSlaMeta,
  getTransportTheme,
  hoyChileIso,
  NvCardItem,
  NvCompactRow,
  NvKanbanBoard,
  TransportBadge
} from '../ingresar/components/ControlTowerViews';
import { puedeVerInformeDiario } from '../ingresar/dailyReport';
import { useFormNVStore } from '../ingresar/store/useFormNVStore';
import { preflightGuardar, primerProblema } from '../ingresar/preflight';
import { sanitizePayload, normNV as normNVLocal, diffNvConflict } from '../ingresar/dataQuality';
import { faltantesEntregaServidor, problemaEntrega } from '../ingresar/requisitosEntrega';
import { versionDeRow } from '../ingresar/optimisticVersion';
import { filtrarTipoNv, resumirTiposNv } from '../tv/tvTipos';
import '../ingresar/components/PillNavCanal.css';

const soloFecha = (v) => (v ? String(v).slice(0, 10) : '');
const ESTADOS_DUPLICADO = ['Entregado', 'En Proceso', 'Shipping', 'En Ruta'];
const INITIAL_VISIBLE_ROWS = 60;
const VISIBLE_ROWS_STEP = 80;

// Días hábiles (+2) para F. Compromiso — igual que el original.
function addBusinessDays(start, days) {
  const r = new Date(start);
  let added = 0;
  const dow = r.getDay();
  if (dow === 0) r.setDate(r.getDate() + 1);
  else if (dow === 6) r.setDate(r.getDate() + 2);
  while (added < days) {
    r.setDate(r.getDate() + 1);
    const d = r.getDay();
    if (d !== 0 && d !== 6) added++;
  }
  return r;
}
function calcFechaCompromiso(aprob, aprobReal) {
  const base = aprobReal || aprob;
  if (!base) return '';
  const d = new Date(base + 'T12:00:00');
  if (isNaN(d.getTime())) return '';
  const r = addBusinessDays(d, 2);
  return `${r.getFullYear()}-${String(r.getMonth() + 1).padStart(2, '0')}-${String(r.getDate()).padStart(2, '0')}`;
}

// ── Modal de detalle amplio en 2 columnas (Formato 2 · Jira/Odoo/Shopify) ──
function DetalleDrawer({
  item,
  puedeEscribir,
  puedeEliminar,
  puedeAprobarReapertura,
  opts,
  onClose,
  onSaved,
  onDeleted
}) {
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [edit, setEdit] = useState({}); // valores editados
  const [saving, setSaving] = useState(false);
  const [facturaInvalida, setFacturaInvalida] = useState(false);
  const [faltantesEntrega, setFaltantesEntrega] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [delConfirm, setDelConfirm] = useState(false);
  const [result, setResult] = useState(null);
  const [solicitudes, setSolicitudes] = useState([]);
  const [solicitudesLoading, setSolicitudesLoading] = useState(false);
  const [reopenReason, setReopenReason] = useState('');
  const [requestingReopen, setRequestingReopen] = useState(false);
  const [pauseChoice, setPauseChoice] = useState('');
  const [pauseReason, setPauseReason] = useState('');
  const [savingPause, setSavingPause] = useState(false);
  const [showStateCorrection, setShowStateCorrection] = useState(false);
  const [correctionReason, setCorrectionReason] = useState('');
  const [correctingState, setCorrectingState] = useState(false);
  const [warehouseIncident, setWarehouseIncident] = useState('');
  const [reportingWarehouseIncident, setReportingWarehouseIncident] = useState(false);

  const snapshotFromItem = useMemo(
    () => ({
      id: item?.id ?? null,
      canal: item?.canal || '',
      nv: item?.nv || '',
      nv_orange: item?.nvOrangeAsociada || '',
      cliente: item?.cliente || '',
      vendedor: item?.vendedor || '',
      ccosto: '',
      division: '',
      estado: item?.estado || '',
      transportista: item?.transportista || '',
      tipo_despacho: '',
      fecha_aprobacion: item?.fechaAprobacion || '',
      fecha_aprobacion_real: item?.fechaAprobacionReal || '',
      fecha_compromiso: item?.fechaCompromiso || '',
      fecha_facturacion: item?.factura ? '' : '',
      fecha_despacho: '',
      fecha_estado: '',
      fecha_registro_nv: '',
      fecha_en_proceso: '',
      fecha_shipping: '',
      fecha_en_ruta: '',
      fecha_entregado: '',
      factura: item?.factura || '',
      guia: item?.guia || '',
      bultos: '',
      valor_factura: '',
      numero_envio: '',
      urgente: item?.urgente === true,
      incidencia: '',
      estado_incidencia: '',
      observaciones_incidencia: '',
      reabierta: item?.reabierta === true,
      fecha_reapertura: '',
      motivo_reapertura: item?.motivoReapertura || '',
      shipping_subestado: item?.shippingSubestado || '',
      shipping_pausa_desde: item?.shippingPausaDesde || '',
      shipping_pausa_motivo: item?.shippingPausaMotivo || '',
      shipping_pausa_elegible_sla: item?.shippingPausaElegibleSla === true
    }),
    [item]
  );

  useEffect(() => {
    let on = true;
    setData(snapshotFromItem);
    setLoading(false);
    lookupById(item.id, { canal: item.canal, nv: item.nv }).then((r) => {
      if (!on) return;
      setData(r.found ? r.data : null);
      setEdit({});
      setLoading(false);
    });
    return () => {
      on = false;
    };
  }, [item, snapshotFromItem]);

  const cargarSolicitudes = useCallback(async () => {
    if (!item?.id) {
      setSolicitudes([]);
      return [];
    }
    setSolicitudesLoading(true);
    try {
      const rows = await listarSolicitudesReapertura(item.id);
      setSolicitudes(rows);
      return rows;
    } catch {
      setSolicitudes([]);
      return [];
    } finally {
      setSolicitudesLoading(false);
    }
  }, [item?.id]);

  useEffect(() => {
    cargarSolicitudes();
  }, [cargarSolicitudes]);

  const detailVal = (field) => (field in edit ? edit[field] : (data?.[field] ?? '' ?? ''));
  const entregaDetalle = () => problemaEntrega({
    estado: detailVal('estado'), valorFactura: detailVal('valor_factura'), bultos: detailVal('bultos'),
    factura: detailVal('factura'), guia: detailVal('guia'),
    fechaFacturacion: detailVal('fecha_facturacion'), fechaDespacho: detailVal('fecha_despacho')
  });
  const setDetailField = (field, value) => {
    setEdit((p) => {
      const next = { ...p, [field]: value };
      // F. Aprobación Real recalcula F. Compromiso (+2 días hábiles), como el original.
      if (field === 'fecha_aprobacion_real') {
        next.fecha_compromiso = calcFechaCompromiso(soloFecha(data?.fecha_aprobacion), value);
      }
      return next;
    });
  };
  const dirty = useMemo(() => {
    const d = {};
    Object.keys(edit).forEach((k) => {
      const orig = data?.[k] ?? '';
      if (String(edit[k] ?? '') !== String(orig ?? '')) d[k] = edit[k];
    });
    return d;
  }, [edit, data]);

  const COL_A_FORM = {
    estado: 'estado',
    urgente: 'urgente',
    transportista: 'transportista',
    tipo_despacho: 'tipoDespacho',
    fecha_compromiso: 'fechaCompromiso',
    fecha_aprobacion_real: 'fechaAprobacionReal',
    fecha_facturacion: 'fechaFacturacion',
    fecha_despacho: 'fechaDespacho',
    factura: 'factura',
    guia: 'guia',
    bultos: 'bultos',
    valor_factura: 'valorFactura',
    numero_envio: 'numeroEnvio',
    estado_incidencia: 'estadoIncidencia',
    observaciones_incidencia: 'observacionesIncidencia'
  };
  const onGuardar = async () => {
    if (facturaInvalida) return;
    const entrega = entregaDetalle();
    if (entrega) { setFaltantesEntrega(entrega.faltantes); return; }
    setSaving(true);
    setResult(null);
    const payload = { id: item.id };
    Object.entries(dirty).forEach(([k, v]) => {
      payload[COL_A_FORM[k] || k] = k === 'urgente' ? String(v) === 'true' : v;
    });
    const res = await guardar(payload);
    setSaving(false);
    const serverMissing = !res.ok && faltantesEntregaServidor(res.message || res.error);
    if (serverMissing) { setFaltantesEntrega(serverMissing); return; }
    if (res.ok) {
      setResult({ success: true, message: 'Cambios guardados' });
      onSaved?.({
        ...item,
        estado: detailVal('estado') || item.estado,
        transportista: detailVal('transportista'),
        urgente: String(detailVal('urgente')) === 'true'
      });
      setTimeout(onClose, 700);
    } else setResult({ success: false, message: res.message || res.error || 'No se pudo guardar' });
  };
  const onEliminar = async () => {
    setDeleting(true);
    const res = await eliminar(item.id);
    setDeleting(false);
    if (res.ok) {
      toast.success(`NV ${item.nv} eliminada`);
      onDeleted?.(item);
      onClose();
    } else {
      setResult({ success: false, message: res.error || 'No se pudo eliminar' });
      setDelConfirm(false);
    }
  };

  const transportistasOpts = opts?.transportistas || [];
  const esUrgente = String(detailVal('urgente')) === 'true';
  const puedeReportarIncidencia =
    ESTADOS_ACTIVOS.includes(detailVal('estado')) || !!detailVal('incidencia');
  const solicitudPendiente = solicitudes.find((req) => req.estado === 'PENDIENTE') || null;
  const isLocked = data?.estado === 'Entregado';
  const estadosDetalle = estadosDisponibles(data?.estado, {
    pausada: Boolean(data?.shipping_subestado)
  });
  const siguienteDetalle = siguienteEstadoPermitido(data?.estado);

  const onGestionarPausa = async (subestado) => {
    const motivo = String(pauseReason || '').trim();
    if (subestado && !motivo) {
      setResult({ success: false, message: 'Debes indicar el motivo de la pausa Shipping.' });
      return;
    }
    setSavingPause(true);
    const res = await gestionarPausaShipping(item.id, subestado, motivo);
    setSavingPause(false);
    if (!res.ok) {
      setResult({
        success: false,
        message: res.message || res.error || 'No se pudo actualizar Shipping.'
      });
      return;
    }
    setData((current) => ({
      ...current,
      shipping_subestado: res.shipping_subestado || '',
      shipping_pausa_desde: res.shipping_pausa_desde || '',
      shipping_pausa_motivo: subestado ? motivo : current?.shipping_pausa_motivo || motivo,
      shipping_pausa_elegible_sla: res.shipping_pausa_elegible_sla === true,
      shipping_pausa_total_segundos:
        res.shipping_pausa_total_segundos ?? current?.shipping_pausa_total_segundos
    }));
    setPauseChoice('');
    setPauseReason('');
    setResult({ success: true, message: res.message });
    onSaved?.({ ...item, estado: 'Shipping', shippingSubestado: res.shipping_subestado || '' });
  };

  const onCorregirEstadoAShipping = async () => {
    const motivo = String(correctionReason || '').trim();
    if (motivo.length < 10 || !/[a-záéíóúüñ]/i.test(motivo)) {
      setResult({
        success: false,
        message: 'Escribe un motivo real de al menos 10 caracteres.'
      });
      return;
    }

    setCorrectingState(true);
    const res = await corregirEstadoAShipping(item.id, motivo);
    setCorrectingState(false);
    if (!res.ok) {
      setResult({
        success: false,
        message: res.message || res.error || 'No se pudo corregir el estado.'
      });
      return;
    }

    const fresh = await lookup(item.canal, item.nv);
    const nextData = fresh.found
      ? fresh.data
      : {
          ...data,
          estado: 'Shipping',
          fecha_estado: res.fecha_estado || data?.fecha_estado,
          fecha_en_ruta: '',
          fecha_despacho: '',
          shipping_subestado: ''
        };
    setData(nextData);
    setEdit({});
    setShowStateCorrection(false);
    setCorrectionReason('');
    setResult({ success: true, message: res.message });
    onSaved?.({
      ...item,
      estado: 'Shipping',
      shippingSubestado: '',
      fechaDespacho: ''
    });
  };

  const onReportarIncidenciaBodega = async () => {
    const observacion = String(warehouseIncident || '').trim();
    if (!observacion) {
      setResult({ success: false, message: 'Describe el problema detectado en el armado.' });
      return;
    }
    setReportingWarehouseIncident(true);
    const res = await reportarIncidenciaArmado(item.id, observacion);
    setReportingWarehouseIncident(false);
    if (!res.ok) {
      setResult({
        success: false,
        message: res.message || res.error || 'No se pudo reportar la incidencia.'
      });
      return;
    }
    setData((current) => ({
      ...current,
      incidencia: 'PROBLEMA DE ARMADO',
      estado_incidencia: 'ABIERTA',
      observaciones_incidencia: observacion,
      incidencia_area: 'BODEGA',
      incidencia_origen: 'POST_ENTREGA'
    }));
    setWarehouseIncident('');
    setResult({ success: true, message: res.message });
  };

  const onSolicitarReapertura = async () => {
    const motivo = String(reopenReason || '').trim();
    if (!motivo) {
      setResult({ success: false, message: 'Debes indicar el motivo de la reapertura.' });
      return;
    }
    setRequestingReopen(true);
    const res = await solicitarReapertura(item.id, motivo);
    setRequestingReopen(false);
    if (res.ok) {
      setReopenReason('');
      await cargarSolicitudes();
      setResult({ success: true, message: res.message || 'Solicitud de reapertura enviada.' });
    } else {
      setResult({
        success: false,
        message: res.message || res.error || 'No se pudo solicitar la reapertura.'
      });
    }
  };

  const modalRef = useRef(null);
  const todayIso = useMemo(() => hoyChileIso(), []);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    if (!modalRef.current) return;
    const ctx = gsap.context(() => {
      gsap.fromTo(
        modalRef.current,
        { opacity: 0, y: 14, scale: 0.98 },
        { opacity: 1, y: 0, scale: 1, duration: 0.28, ease: 'power3.out', clearProps: 'transform' }
      );
    }, modalRef);
    return () => ctx.revert();
  }, []);

  const estadoActual = detailVal('estado') || data?.estado || item.estado;
  const sla = useMemo(
    () =>
      computeSlaMeta(
        {
          estado: estadoActual,
          fechaCompromiso: detailVal('fecha_compromiso') || data?.fecha_compromiso,
          fechaAprobacion: data?.fecha_aprobacion,
          fechaAprobacionReal: detailVal('fecha_aprobacion_real') || data?.fecha_aprobacion_real,
          shippingSubestado: data?.shipping_subestado
        },
        todayIso
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [estadoActual, edit.fecha_compromiso, edit.fecha_aprobacion_real, data, todayIso]
  );

  const dirtyCount = Object.keys(dirty).length;
  const avanzandoEstado = Boolean(siguienteDetalle && estadoActual === siguienteDetalle);
  const puedeAvanzar =
    Boolean(data && puedeEscribir && !isLocked && siguienteDetalle && !data?.shipping_subestado);

  const INCIDENCIA_SHORT = {
    'PROBLEMAS DE DIRECCIÓN': 'Dirección',
    'PROBLEMAS DE TRANSPORTE': 'Transporte',
    'PROBLEMA DE ARMADO': 'Armado',
    OTRO: 'Otro'
  };

  return createPortal(
    <div
      className="panel-portal fixed inset-0 z-[120] flex items-center justify-center p-2 sm:p-5"
      onClick={onClose}
    >
      {faltantesEntrega && (
        <div onClick={(event) => event.stopPropagation()}>
          <EntregaIncompletaModal
            faltantes={faltantesEntrega}
            onClose={() => setFaltantesEntrega(null)}
          />
        </div>
      )}
      <div className="absolute inset-0 bg-slate-900/45 backdrop-blur-[2px]" />
      <div
        ref={modalRef}
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-5xl max-h-[94vh] sm:max-h-[90vh] bg-white rounded-2xl sm:rounded-[1.4rem] flex flex-col shadow-[0_24px_70px_-18px_rgba(15,23,42,0.45)] border border-slate-200/90 overflow-hidden"
      >
        {/* ── Header del Modal ── */}
        <header className="shrink-0 bg-white border-b border-slate-200/80 px-4 sm:px-6 py-3.5 flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2.5 flex-wrap min-w-0">
            <h2 className="text-[18px] sm:text-[20px] font-black text-slate-900 tracking-tight">
              NV {item.nv}
            </h2>
            <CanalBadge canal={item.canal} />
            <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11.5px] font-bold text-slate-700">
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ background: colorFor(estadoActual) }}
              />
              {estadoActual}
            </span>
            {String(item.canal).toLowerCase() === 'varios' && (
              <span className="rounded-md bg-indigo-50 px-2 py-0.5 text-[10.5px] font-bold text-indigo-700">
                {data?.varios_tipo || item.variosTipo || 'Sin especificar'}
              </span>
            )}
            {esUrgente && (
              <span className="inline-flex items-center gap-1 rounded-full bg-red-50 border border-red-200 px-2 py-0.5 text-[10.5px] font-bold text-red-700">
                🚨 Urgente
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 ml-auto">
            {puedeAvanzar && (
              <button
                type="button"
                onClick={() =>
                  setDetailField('estado', avanzandoEstado ? data.estado : siguienteDetalle)
                }
                className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-[12.5px] font-bold transition-all active:scale-[0.98] ${
                  avanzandoEstado
                    ? 'bg-emerald-600 text-white shadow-sm ring-2 ring-emerald-200'
                    : 'bg-teal-600 hover:bg-teal-700 text-white shadow-sm'
                }`}
                title={
                  avanzandoEstado
                    ? `Clic para volver a ${data.estado}`
                    : `Preparar avance a ${siguienteDetalle}`
                }
              >
                <span>
                  {avanzandoEstado
                    ? `✓ Avanzar a ${siguienteDetalle}`
                    : `Avanzar a ${siguienteDetalle}`}
                </span>
                {!avanzandoEstado && <ArrowRight size={14} />}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar detalle"
              className="w-9 h-9 rounded-xl hover:bg-slate-100 flex items-center justify-center text-slate-400 hover:text-slate-700 transition-colors"
            >
              <X size={18} />
            </button>
          </div>
        </header>

        {/* ── Cuerpo en 2 columnas (Izquierda: edición · Derecha: Resumen de Orden) ── */}
        <div className="flex-1 overflow-y-auto min-h-0">
          {!data && loading ? (
            <div className="py-20 text-center">
              <span className="inline-block w-6 h-6 border-2 border-slate-300 border-t-orange-500 rounded-full animate-spin" />
              <p className="text-sm text-slate-400 mt-3">Cargando datos…</p>
            </div>
          ) : !data ? (
            <div className="py-20 text-center text-sm text-slate-400">
              No se pudieron cargar los datos de esta NV.
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_310px] min-h-full">
              {/* ── COLUMNA IZQUIERDA (65%): Edición completa sin scroll en desktop ── */}
              <div className="p-4 sm:p-6 space-y-5">
                {data?.reabierta && (
                  <section className="rounded-xl border border-orange-200 bg-orange-50/80 px-4 py-3">
                    <div className="flex items-start gap-3">
                      <div className="mt-0.5 h-8 w-8 rounded-lg bg-orange-100 text-orange-700 flex items-center justify-center shrink-0">
                        <Undo2 size={15} />
                      </div>
                      <div className="min-w-0">
                        <div className="text-[10px] font-black uppercase tracking-[0.14em] text-orange-700">
                          N.V. reabierta
                        </div>
                        <div className="mt-0.5 text-[13px] font-semibold text-slate-800">
                          {data.motivo_reapertura || 'Sin motivo informado.'}
                        </div>
                        {data.fecha_reapertura && (
                          <div className="text-[11px] text-slate-500">
                            Aprobada el {soloFecha(data.fecha_reapertura)}
                          </div>
                        )}
                      </div>
                    </div>
                  </section>
                )}

                {isLocked ? (
                  <div className="space-y-4">
                    <section className="rounded-xl border border-red-200 bg-red-50/80 px-4 py-3.5">
                      <div className="flex items-start gap-3">
                        <div className="mt-0.5 h-9 w-9 rounded-xl bg-red-100 text-red-700 flex items-center justify-center shrink-0">
                          <LockKeyhole size={17} />
                        </div>
                        <div className="min-w-0">
                          <div className="text-[11px] font-black uppercase tracking-[0.14em] text-red-700">
                            N.V. entregada bloqueada
                          </div>
                          <div className="mt-1 text-[13px] text-slate-700">
                            No puede editarse directo para proteger OTIF/SLA. Usa solicitud de
                            reapertura o reporta incidencia post-entrega.
                          </div>
                        </div>
                      </div>
                    </section>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <section className="rounded-2xl border border-amber-200 bg-amber-50/60 p-4 space-y-3">
                        <div className="flex items-start gap-2.5">
                          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-amber-100 text-amber-700">
                            <AlertTriangle size={16} />
                          </div>
                          <div className="min-w-0">
                            <h3 className="text-[11px] font-black uppercase tracking-[0.12em] text-amber-800">
                              Problema de armado · Bodega
                            </h3>
                            <p className="mt-0.5 text-[11.5px] text-slate-600">
                              Registra error post-entrega sin reabrir la N.V.
                            </p>
                          </div>
                        </div>
                        {data?.incidencia_origen === 'POST_ENTREGA' && (
                          <div className="rounded-xl border border-amber-200 bg-white px-3 py-2.5 text-xs text-slate-700">
                            <div className="font-bold text-amber-800">Incidencia abierta · Bodega</div>
                            <div className="mt-1">{data.observaciones_incidencia}</div>
                          </div>
                        )}
                        {puedeEscribir && (
                          <div className="space-y-2">
                            <textarea
                              value={warehouseIncident}
                              onChange={(e) => setWarehouseIncident(e.target.value)}
                              className="field-input min-h-[76px] resize-y"
                              placeholder="Describe qué producto se armó mal y cómo fue detectado..."
                            />
                            <button
                              type="button"
                              onClick={onReportarIncidenciaBodega}
                              disabled={reportingWarehouseIncident}
                              className="w-full rounded-xl bg-amber-600 hover:bg-amber-700 px-3.5 py-2.5 text-xs font-bold text-white disabled:opacity-50"
                            >
                              {reportingWarehouseIncident
                                ? 'Reportando...'
                                : 'Reportar incidencia a Bodega'}
                            </button>
                          </div>
                        )}
                      </section>

                      <section className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
                        <h3 className="text-[11px] font-black uppercase tracking-[0.12em] text-slate-600">
                          Solicitud de reapertura
                        </h3>
                        {solicitudesLoading ? (
                          <div className="text-xs text-slate-500">Cargando solicitudes...</div>
                        ) : solicitudPendiente ? (
                          <div className="space-y-3">
                            <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-3">
                              <div className="text-[10px] font-black uppercase tracking-[0.14em] text-amber-700">
                                Solicitud pendiente
                              </div>
                              <div className="mt-1 text-xs font-semibold text-slate-800">
                                {solicitudPendiente.motivo}
                              </div>
                              <div className="mt-1 text-[11px] text-slate-500">
                                Por {solicitudPendiente.solicitada_por_nombre || 'Usuario'} el{' '}
                                {soloFecha(solicitudPendiente.solicitada_at)}
                              </div>
                            </div>
                            {puedeAprobarReapertura && (
                              <button
                                type="button"
                                onClick={() => {
                                  onClose();
                                  navigate('/panel/reaperturas');
                                }}
                                className="w-full rounded-xl bg-blue-600 px-3.5 py-2.5 text-xs font-bold text-white hover:bg-blue-700"
                              >
                                Abrir bandeja de reaperturas
                              </button>
                            )}
                          </div>
                        ) : puedeEscribir ? (
                          <div className="space-y-2">
                            <textarea
                              value={reopenReason}
                              onChange={(e) => setReopenReason(e.target.value)}
                              className="field-input min-h-[76px] resize-y"
                              placeholder="Motivo obligatorio para devolver esta N.V. a En Proceso..."
                            />
                            <button
                              type="button"
                              onClick={onSolicitarReapertura}
                              disabled={requestingReopen}
                              className="w-full rounded-xl bg-orange-500 hover:bg-orange-600 px-3.5 py-2.5 text-xs font-bold text-white disabled:opacity-50"
                            >
                              {requestingReopen ? 'Enviando...' : 'Solicitar reapertura'}
                            </button>
                          </div>
                        ) : (
                          <div className="text-xs text-slate-500">
                            Solo un usuario con permisos de gestión puede solicitar reapertura.
                          </div>
                        )}
                      </section>
                    </div>
                  </div>
                ) : !puedeEscribir ? (
                  <div className="text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-xl px-4 py-3">
                    Solo lectura · necesitas el permiso <b>manage_panel</b> para editar.
                  </div>
                ) : (
                  <>
                    {/* Aviso de requisitos faltantes si está marcando Entregado */}
                    {entregaDetalle() && (
                      <div
                        role="status"
                        className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-medium text-amber-800"
                      >
                        {entregaDetalle().message}
                      </div>
                    )}

                    {/* 1. LOGÍSTICA Y TRANSPORTE */}
                    <section className="space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-[13px] font-extrabold text-slate-900">
                          Logística y Transporte
                        </h3>
                        {estadosDetalle.length > 1 && (
                          <span className="text-[11px] text-slate-400 hidden sm:inline">
                            {avanzandoEstado
                              ? `Se guardará como ${siguienteDetalle}`
                              : `Siguiente paso: ${siguienteDetalle}`}
                          </span>
                        )}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_auto] gap-3 items-end">
                        <div>
                          <label className="field-label">Tipo Despacho</label>
                          <select
                            value={detailVal('tipo_despacho')}
                            onChange={(e) => setDetailField('tipo_despacho', e.target.value)}
                            className="field-input"
                          >
                            <option value="">—</option>
                            {(opts?.tiposDespacho || TIPOS_DESPACHO).map((t) => (
                              <option key={t} value={t}>
                                {t}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <div className="flex items-center justify-between gap-2 mb-1">
                            <label className="field-label !mb-0">Transportista</label>
                            {detailVal('transportista') && (
                              <TransportBadge
                                transportista={detailVal('transportista')}
                                estado={estadoActual}
                                compact
                              />
                            )}
                          </div>
                          {transportistasOpts.length > 0 ? (
                            <select
                              value={detailVal('transportista')}
                              onChange={(e) => setDetailField('transportista', e.target.value)}
                              className="field-input"
                            >
                              <option value="">—</option>
                              {(detailVal('transportista') &&
                              !transportistasOpts.includes(detailVal('transportista'))
                                ? [detailVal('transportista'), ...transportistasOpts]
                                : transportistasOpts
                              ).map((t) => (
                                <option key={t} value={t}>
                                  {t}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <input
                              type="text"
                              value={detailVal('transportista')}
                              onChange={(e) => setDetailField('transportista', e.target.value)}
                              className="field-input"
                            />
                          )}
                        </div>

                        <div className="flex items-center justify-between sm:flex-col sm:items-center gap-1.5 pb-1">
                          <span className="text-[10.5px] font-bold uppercase tracking-wide text-slate-500">
                            Urgente
                          </span>
                          <button
                            type="button"
                            onClick={() => setDetailField('urgente', esUrgente ? 'false' : 'true')}
                            aria-pressed={esUrgente}
                            className={`relative w-12 h-7 rounded-full transition-colors ${
                              esUrgente ? 'bg-red-500 ring-2 ring-red-200' : 'bg-slate-200'
                            }`}
                          >
                            <span
                              className={`absolute top-0.5 left-0.5 w-6 h-6 bg-white rounded-full shadow transition-transform ${
                                esUrgente ? 'translate-x-5' : ''
                              }`}
                            />
                          </button>
                        </div>
                      </div>

                      {data?.estado === 'En Ruta' && (
                        <div className="rounded-xl border border-amber-200 bg-amber-50/70 px-3.5 py-2.5">
                          {!showStateCorrection ? (
                            <div className="flex items-center justify-between gap-2 flex-wrap">
                              <span className="text-[11.5px] font-medium text-amber-800">
                                ¿Enviada a En Ruta por error?
                              </span>
                              <button
                                type="button"
                                onClick={() => setShowStateCorrection(true)}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-[11.5px] font-bold text-amber-800 hover:bg-amber-100"
                              >
                                <Undo2 size={12} /> Corregir y volver a Shipping
                              </button>
                            </div>
                          ) : (
                            <div className="space-y-2">
                              <textarea
                                value={correctionReason}
                                onChange={(e) => setCorrectionReason(e.target.value)}
                                maxLength={500}
                                className="field-input min-h-[70px] resize-y"
                                placeholder="Motivo obligatorio (mín. 10 caracteres): explica por qué vuelve a Shipping..."
                              />
                              <div className="flex justify-end gap-2">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setShowStateCorrection(false);
                                    setCorrectionReason('');
                                  }}
                                  disabled={correctingState}
                                  className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-600"
                                >
                                  Cancelar
                                </button>
                                <button
                                  type="button"
                                  onClick={onCorregirEstadoAShipping}
                                  disabled={correctingState}
                                  className="rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-bold text-white disabled:opacity-50"
                                >
                                  {correctingState ? 'Corrigiendo...' : 'Confirmar corrección'}
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                    </section>

                    {/* 2. FECHAS Y DOCUMENTOS */}
                    <section className="space-y-3 pt-4 border-t border-slate-100">
                      <h3 className="text-[13px] font-extrabold text-slate-900">
                        Fechas y Documentos
                      </h3>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                        <div>
                          <label className="field-label">F. Aprobación</label>
                          <input
                            type="date"
                            value={detailVal('fecha_aprobacion_real')}
                            readOnly
                            className="field-input bg-slate-50 text-slate-500 cursor-not-allowed"
                          />
                        </div>
                        <div>
                          <label className="field-label">
                            F. Compromiso{' '}
                            <span
                              className="normal-case font-semibold"
                              style={{ color: detailVal('fecha_compromiso') ? ACCENT : '#9ca3af' }}
                            >
                              (auto)
                            </span>
                          </label>
                          <input
                            type="date"
                            value={detailVal('fecha_compromiso')}
                            readOnly
                            className="field-input bg-slate-50 text-slate-500 cursor-not-allowed"
                          />
                        </div>
                        <div>
                          <label className="field-label">F. Facturación</label>
                          <input
                            type="date"
                            value={detailVal('fecha_facturacion')}
                            onChange={(e) => setDetailField('fecha_facturacion', e.target.value)}
                            className="field-input"
                          />
                        </div>
                        <div>
                          <label className="field-label">F. Despacho</label>
                          <input
                            type="date"
                            value={detailVal('fecha_despacho')}
                            onChange={(e) => setDetailField('fecha_despacho', e.target.value)}
                            className="field-input"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                        <div>
                          <label className="field-label">Factura</label>
                          <input
                            type="text"
                            value={detailVal('factura')}
                            onChange={(e) => setDetailField('factura', e.target.value)}
                            className="field-input"
                            placeholder="Ej. 88291"
                          />
                        </div>
                        <div>
                          <label className="field-label">Guía</label>
                          <input
                            type="text"
                            value={detailVal('guia')}
                            onChange={(e) => setDetailField('guia', e.target.value)}
                            className="field-input"
                            placeholder="Ej. 10928"
                          />
                        </div>
                        <div>
                          <label className="field-label">N° Envío</label>
                          <input
                            type="text"
                            value={detailVal('numero_envio')}
                            onChange={(e) => setDetailField('numero_envio', e.target.value)}
                            className="field-input"
                            placeholder="OT / Tracking"
                          />
                        </div>
                        <div>
                          <label className="field-label">Bultos</label>
                          <input
                            type="number"
                            min="1"
                            step="1"
                            value={detailVal('bultos')}
                            onChange={(e) => setDetailField('bultos', e.target.value)}
                            className="field-input"
                            placeholder="1"
                          />
                        </div>
                        <div className="col-span-2 sm:col-span-1">
                          <label className="field-label">Valor CLP</label>
                          <FacturaClpInput
                            value={detailVal('valor_factura')}
                            onChange={(value) => setDetailField('valor_factura', value)}
                            onValidityChange={(valid) => setFacturaInvalida(!valid)}
                          />
                        </div>
                      </div>
                    </section>

                    {/* 3. INCIDENCIAS */}
                    {puedeReportarIncidencia && (
                      <section className="space-y-2.5 pt-4 border-t border-slate-100">
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="text-[13px] font-extrabold text-slate-900">Incidencias</h3>
                          <span className="text-[11px] text-slate-400">
                            Reportar / seleccionar incidencia logística
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {INCIDENCIAS_NV.map((tipo) => {
                            const active = detailVal('incidencia') === tipo;
                            const Icon =
                              tipo === 'PROBLEMAS DE DIRECCIÓN'
                                ? MapPinned
                                : tipo === 'PROBLEMAS DE TRANSPORTE'
                                  ? Truck
                                  : AlertTriangle;
                            return (
                              <button
                                key={tipo}
                                type="button"
                                onClick={() => {
                                  const nextActive = !active;
                                  setDetailField('incidencia', nextActive ? tipo : '');
                                  setDetailField(
                                    'estado_incidencia',
                                    nextActive
                                      ? detailVal('estado_incidencia') || 'ABIERTA'
                                      : 'ABIERTA'
                                  );
                                  if (!nextActive) setDetailField('observaciones_incidencia', '');
                                }}
                                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-[12px] font-bold transition-all ${
                                  active
                                    ? 'border-orange-500 bg-orange-500 text-white shadow-sm'
                                    : 'border-slate-200 bg-white text-slate-600 hover:border-orange-300 hover:bg-orange-50'
                                }`}
                              >
                                <Icon size={13} />
                                {INCIDENCIA_SHORT[tipo] || tipo}
                              </button>
                            );
                          })}
                        </div>

                        {detailVal('incidencia') && (
                          <div className="grid grid-cols-1 sm:grid-cols-[180px_1fr] gap-2.5 pt-1">
                            <div>
                              <label className="field-label">Estado incidencia</label>
                              <select
                                value={detailVal('estado_incidencia') || 'ABIERTA'}
                                onChange={(e) => setDetailField('estado_incidencia', e.target.value)}
                                className="field-input"
                              >
                                {ESTADOS_INCIDENCIA.map((opt) => (
                                  <option key={opt} value={opt}>
                                    {opt}
                                  </option>
                                ))}
                              </select>
                            </div>
                            <div>
                              <label className="field-label">Observaciones</label>
                              <input
                                type="text"
                                value={detailVal('observaciones_incidencia')}
                                onChange={(e) =>
                                  setDetailField('observaciones_incidencia', e.target.value)
                                }
                                className="field-input"
                                placeholder="Detalle de la incidencia..."
                              />
                            </div>
                          </div>
                        )}
                      </section>
                    )}
                  </>
                )}

                {result && (
                  <div
                    className={`rounded-xl px-3.5 py-2.5 text-[12.5px] font-semibold ${
                      result.success
                        ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                        : 'bg-red-50 text-red-600 border border-red-200'
                    }`}
                  >
                    {result.success ? '✓ ' : '⚠ '}
                    {result.message}
                  </div>
                )}
              </div>

              {/* ── COLUMNA DERECHA (35%): Resumen de Orden fijo ── */}
              <aside className="bg-slate-50/85 border-t lg:border-t-0 lg:border-l border-slate-200/80 p-4 sm:p-5 space-y-4">
                <h3 className="text-[13px] font-extrabold text-slate-900">Resumen de Orden</h3>

                <div className="rounded-xl border border-slate-200/90 bg-white divide-y divide-slate-100 text-[12.5px]">
                  <div className="px-3.5 py-2.5 flex items-center justify-between gap-2">
                    <span className="text-slate-500 font-medium">SLA</span>
                    <span
                      className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-bold ${sla.pillBg}`}
                    >
                      {sla.label}
                      {sla.date ? ` (${sla.date.slice(5).split('-').reverse().join('/')})` : ''}
                    </span>
                  </div>
                  {[
                    { l: 'Cliente', v: data.cliente },
                    { l: 'Vendedor', v: data.vendedor },
                    { l: 'C. Costo', v: data.ccosto || data.centro_costo },
                    { l: 'División', v: data.division },
                    { l: 'Tipo N.V.', v: data.tipo_nv || 'Sin clasificar' }
                  ].map((row) => (
                    <div
                      key={row.l}
                      className="px-3.5 py-2.5 flex items-center justify-between gap-3"
                    >
                      <span className="text-slate-500 font-medium shrink-0">{row.l}</span>
                      <span
                        className="font-semibold text-slate-800 text-right truncate"
                        title={row.v || '—'}
                      >
                        {row.v || '—'}
                      </span>
                    </div>
                  ))}
                  {item.canal === 'ptm' && (data?.nv_orange || item.nvOrangeAsociada) && (
                    <div className="px-3.5 py-2.5 flex items-center justify-between gap-2">
                      <span className="text-slate-500 font-medium shrink-0">Orange</span>
                      <OrangeAsociada numero={data?.nv_orange || item.nvOrangeAsociada} />
                    </div>
                  )}
                </div>

                {/* Control de Pausa Shipping en el sidebar derecho */}
                {data?.estado === 'Shipping' && puedeEscribir && !isLocked && (
                  <div className="rounded-xl border border-violet-200 bg-violet-50/70 p-3.5 space-y-2.5">
                    <div className="text-[10.5px] font-black uppercase tracking-[0.14em] text-violet-700">
                      Pausa Shipping (SLA)
                    </div>
                    {data.shipping_subestado ? (
                      <div className="space-y-2.5">
                        <div className="rounded-lg border border-violet-200 bg-white px-3 py-2">
                          <div className="text-xs font-bold text-slate-800">
                            {SHIPPING_SUBESTADOS.find((s) => s.value === data.shipping_subestado)
                              ?.label || data.shipping_subestado}
                          </div>
                          <div className="mt-0.5 text-[11px] text-slate-500">
                            {data.shipping_pausa_motivo || 'Sin detalle.'}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => onGestionarPausa(null)}
                          disabled={savingPause}
                          className="w-full rounded-lg bg-emerald-600 hover:bg-emerald-700 px-3 py-2 text-xs font-bold text-white disabled:opacity-50"
                        >
                          {savingPause ? 'Reactivando...' : 'Reactivar para despacho'}
                        </button>
                      </div>
                    ) : (
                      <div className="space-y-2">
                        <div className="grid grid-cols-1 gap-1.5">
                          {SHIPPING_SUBESTADOS.map((option) => (
                            <button
                              key={option.value}
                              type="button"
                              onClick={() =>
                                setPauseChoice(pauseChoice === option.value ? '' : option.value)
                              }
                              className={`rounded-lg border px-2.5 py-2 text-[11.5px] font-bold text-left transition-all ${
                                pauseChoice === option.value
                                  ? 'border-violet-600 bg-violet-600 text-white'
                                  : 'border-slate-200 bg-white text-slate-600 hover:border-violet-300'
                              }`}
                            >
                              {option.label}
                            </button>
                          ))}
                        </div>
                        {pauseChoice && (
                          <>
                            <textarea
                              value={pauseReason}
                              onChange={(e) => setPauseReason(e.target.value)}
                              className="field-input min-h-[64px] resize-y text-xs"
                              placeholder="Motivo obligatorio y responsable..."
                            />
                            <button
                              type="button"
                              onClick={() => onGestionarPausa(pauseChoice)}
                              disabled={savingPause}
                              className="w-full rounded-lg bg-violet-600 hover:bg-violet-700 px-3 py-2 text-xs font-bold text-white disabled:opacity-50"
                            >
                              {savingPause ? 'Guardando...' : 'Confirmar pausa'}
                            </button>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                )}

                <div className="rounded-xl border border-slate-200/80 bg-white/80 px-3 py-2.5 text-[11px] text-slate-500 leading-relaxed">
                  {data?.shipping_subestado
                    ? 'N.V. pausada en Shipping. Reactívala antes de avanzar a En Ruta.'
                    : siguienteDetalle
                      ? `Secuencia obligatoria: desde ${data?.estado} solo se permite avanzar a ${siguienteDetalle}.`
                      : 'Estado final bloqueado. Usa reapertura o incidencia post-entrega.'}
                </div>
              </aside>
            </div>
          )}
        </div>

        {/* ── Footer fijo (Eliminar discreto a la izquierda · Cancelar + Guardar a la derecha) ── */}
        {data && (
          <footer className="shrink-0 bg-white border-t border-slate-200/80 px-4 sm:px-6 py-3 flex items-center justify-between gap-3 flex-wrap">
            <div>
              {puedeEliminar &&
                (!delConfirm ? (
                  <button
                    type="button"
                    onClick={() => setDelConfirm(true)}
                    className="inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-[12.5px] font-bold text-red-600 hover:bg-red-50 transition-colors"
                  >
                    <Trash2 size={14} /> Eliminar NV
                  </button>
                ) : (
                  <div className="inline-flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-1.5">
                    <span className="text-xs font-bold text-red-700">¿Eliminar NV {item.nv}?</span>
                    <button
                      type="button"
                      onClick={() => setDelConfirm(false)}
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                    >
                      No
                    </button>
                    <button
                      type="button"
                      onClick={onEliminar}
                      disabled={deleting}
                      className="rounded-lg bg-red-600 hover:bg-red-700 px-2.5 py-1 text-xs font-bold text-white disabled:opacity-60"
                    >
                      {deleting ? 'Eliminando…' : 'Sí, eliminar'}
                    </button>
                  </div>
                ))}
            </div>

            <div className="flex items-center gap-2.5 ml-auto">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-slate-200 bg-white hover:bg-slate-50 px-4 py-2 text-[13px] font-bold text-slate-600 transition-colors"
              >
                Cancelar
              </button>
              {puedeEscribir && !isLocked && (
                <button
                  type="button"
                  onClick={onGuardar}
                  disabled={saving || facturaInvalida || dirtyCount === 0}
                  className="inline-flex items-center gap-2 rounded-xl px-5 py-2 text-[13px] font-bold text-white shadow-sm active:scale-[0.98] transition-all disabled:opacity-45 disabled:cursor-not-allowed"
                  style={{ background: ACCENT }}
                >
                  {saving ? (
                    <>
                      <span className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                      Guardando…
                    </>
                  ) : (
                    <>
                      <Save size={15} />
                      {dirtyCount > 0
                        ? `Guardar cambios (${dirtyCount})`
                        : 'Guardar cambios'}
                    </>
                  )}
                </button>
              )}
            </div>
          </footer>
        )}
      </div>
    </div>,
    document.body
  );
}

// ── Pestaña Buscar (Torre de Control de N.V. activas) ───────────────────────
function readSavedViewMode() {
  try {
    const v = localStorage.getItem('cco_panel_nv_view');
    if (v === 'compacta' || v === 'tarjetas' || v === 'kanban') return v;
  } catch {
    /* noop */
  }
  return 'compacta';
}

function TabBuscar({ puedeEscribir, puedeEliminar, puedeAprobarReapertura }) {
  const [lista, setLista] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filtro, setFiltro] = useState('Todos');
  const [filtroTipo, setFiltroTipo] = useState('Todos');
  const [filtroUrgencia, setFiltroUrgencia] = useState('todas');
  const [filtroTransporte, setFiltroTransporte] = useState('Todos');
  const [viewMode, setViewMode] = useState(readSavedViewMode);
  const [q, setQ] = useState('');
  const [remoto, setRemoto] = useState(null); // resultados de búsqueda en TODA la tabla
  const [localSearch, setLocalSearch] = useState([]);
  const [buscando, setBuscando] = useState(false);
  const [sel, setSel] = useState(null);
  const [opts, setOpts] = useState(null);
  const [exportando, setExportando] = useState(false);
  const [visibleCount, setVisibleCount] = useState(INITIAL_VISIBLE_ROWS);
  const loadMoreRef = useRef(null);
  const remoteReqRef = useRef(0);
  const listAnimRef = useRef(null);
  const todayIso = useMemo(() => hoyChileIso(), []);

  const changeViewMode = useCallback((nextMode) => {
    setViewMode(nextMode);
    try {
      localStorage.setItem('cco_panel_nv_view', nextMode);
    } catch {
      /* noop */
    }
  }, []);

  useEffect(() => {
    if (!listAnimRef.current) return;
    const ctx = gsap.context(() => {
      gsap.fromTo(
        listAnimRef.current,
        { opacity: 0, y: 8 },
        { opacity: 1, y: 0, duration: 0.26, ease: 'power2.out', clearProps: 'transform' }
      );
    }, listAnimRef);
    return () => ctx.revert();
  }, [viewMode]);

  const cargar = useCallback((force = false) => {
    setLoading(true);
    listaActivas({ force, full: true })
      .then((rows) => {
        setLista(rows);
        setLoading(false);
      })
      .catch(() => {
        setLista([]);
        setLoading(false);
      });
  }, []);
  useEffect(() => {
    cargar();
  }, [cargar]);

  // Al salir de En Ruta, limpiar filtro de transportista si estaba activo
  useEffect(() => {
    if (filtro !== 'En Ruta' && filtroTransporte !== 'Todos') {
      setFiltroTransporte('Todos');
    }
  }, [filtro, filtroTransporte]);

  // Búsqueda local sobre la lista cargada.
  const enBusqueda = q.trim().length >= 2;
  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) {
      setLocalSearch([]);
      return;
    }
    setLocalSearch(buscarOperacionesUltraLocal(lista, term, { limit: 120 }));
  }, [q, lista]);

  // Búsqueda remota contra TODA la tabla (incluye Entregado/NULA/etc.).
  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) {
      setRemoto(null);
      setBuscando(false);
      return;
    }
    setBuscando(true);
    const reqId = remoteReqRef.current + 1;
    remoteReqRef.current = reqId;
    const controller = new AbortController();
    const h = setTimeout(() => {
      buscarOperaciones(term, { limit: 120, signal: controller.signal })
        .then((rows) => {
          if (remoteReqRef.current === reqId) setRemoto(rows);
        })
        .catch(() => {
          if (remoteReqRef.current === reqId) setRemoto([]);
        })
        .finally(() => {
          if (remoteReqRef.current === reqId) setBuscando(false);
        });
    }, 450);
    return () => {
      clearTimeout(h);
      controller.abort();
    };
  }, [q]);

  // Descarga TODA la tabla de operaciones (todas las columnas y datos) a Excel.
  const onExportar = useCallback(async () => {
    setExportando(true);
    try {
      const rows = await exportarOperaciones();
      if (!rows.length) {
        toast.warning('No hay operaciones para exportar.');
        return;
      }
      await exportToExcel({
        filename: 'Operaciones_NV',
        sheets: [{ name: 'Notas de Venta', rows, columnFormats: { 'VALOR FACTURA': '"$" #,##0.##' } }]
      });
      toast.success(`Exportadas ${rows.length} N.V. a Excel`);
    } catch (e) {
      toast.error('No se pudo exportar: ' + (e?.message || 'error'));
    } finally {
      setExportando(false);
    }
  }, []);

  // En búsqueda: se muestran los resultados de TODA la tabla (cualquier estado),
  // sin aplicar el filtro de pills (que es solo de estados activos). Sin término:
  // la lista de activas con su filtro por estado.
  const baseFiltrada = useMemo(() => {
    if (enBusqueda) return fusionarResultadosBusqueda(localSearch, remoto || [], q, { limit: 160 });
    return lista.filter((r) => filtro === 'Todos' || r.estado === filtro);
  }, [enBusqueda, localSearch, remoto, q, lista, filtro]);

  const porTipo = useMemo(() => filtrarTipoNv(baseFiltrada, filtroTipo), [baseFiltrada, filtroTipo]);

  // Contadores de urgencia SLA sobre la vista actual
  const urgenciaCounts = useMemo(() => {
    let vencidas = 0;
    let hoy = 0;
    let pausadas = 0;
    porTipo.forEach((r) => {
      const sla = computeSlaMeta(r, todayIso);
      if (sla.status === 'vencida') vencidas += 1;
      else if (sla.status === 'hoy') hoy += 1;
      else if (sla.status === 'pausada') pausadas += 1;
    });
    return { vencidas, hoy, pausadas };
  }, [porTipo, todayIso]);

  // Desglose de transportistas cuando el usuario está en "En Ruta"
  const enRutaCarriers = useMemo(() => {
    if (enBusqueda || filtro !== 'En Ruta') return [];
    const counts = new Map();
    porTipo.forEach((r) => {
      const name = String(r.transportista || '').trim() || '__SIN_TRANSPORTE__';
      counts.set(name, (counts.get(name) || 0) + 1);
    });
    return Array.from(counts.entries())
      .map(([key, count]) => ({
        key,
        label: key === '__SIN_TRANSPORTE__' ? 'Sin transporte' : key,
        count
      }))
      .sort((a, b) => {
        if (a.key === '__SIN_TRANSPORTE__') return 1;
        if (b.key === '__SIN_TRANSPORTE__') return -1;
        return b.count - a.count;
      });
  }, [enBusqueda, filtro, porTipo]);

  const filtrada = useMemo(() => {
    return porTipo.filter((r) => {
      if (filtroUrgencia !== 'todas') {
        const sla = computeSlaMeta(r, todayIso);
        if (filtroUrgencia === 'vencidas' && sla.status !== 'vencida') return false;
        if (filtroUrgencia === 'hoy' && sla.status !== 'hoy') return false;
        if (filtroUrgencia === 'pausadas' && sla.status !== 'pausada') return false;
      }
      if (!enBusqueda && filtro === 'En Ruta' && filtroTransporte !== 'Todos') {
        const name = String(r.transportista || '').trim() || '__SIN_TRANSPORTE__';
        if (name !== filtroTransporte) return false;
      }
      return true;
    });
  }, [porTipo, filtroUrgencia, todayIso, enBusqueda, filtro, filtroTransporte]);

  const visibleRows = useMemo(() => filtrada.slice(0, visibleCount), [filtrada, visibleCount]);
  const conteo = useMemo(() => {
    const m = {};
    lista.forEach((r) => {
      m[r.estado] = (m[r.estado] || 0) + 1;
    });
    return m;
  }, [lista]);
  const conteoTipos = useMemo(() => {
    const tipos = ['N.V Mobiliario - Ortopédicos', 'N.V Ortopedia', 'N.V Mobiliario', 'Sin clasificar'];
    return resumirTiposNv(baseFiltrada, tipos);
  }, [baseFiltrada]);

  useEffect(() => {
    setVisibleCount((prev) => {
      const nextBase = Math.min(filtrada.length, INITIAL_VISIBLE_ROWS);
      return prev === nextBase && prev <= filtrada.length ? prev : nextBase;
    });
  }, [enBusqueda, filtro, filtroTipo, filtroUrgencia, filtroTransporte, q, filtrada.length]);

  useEffect(() => {
    if (!sel || opts) return;
    opciones()
      .then(setOpts)
      .catch(() => {});
  }, [sel, opts]);

  useEffect(() => {
    if (viewMode === 'kanban' || visibleCount >= filtrada.length) return undefined;
    const node = loadMoreRef.current;
    if (!node) return undefined;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisibleCount((prev) => Math.min(prev + VISIBLE_ROWS_STEP, filtrada.length));
        }
      },
      { root: null, rootMargin: '240px 0px', threshold: 0 }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [viewMode, visibleCount, filtrada.length]);

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-slate-200/90 bg-white p-3.5 sm:p-4 shadow-[0_12px_32px_-24px_rgba(15,23,42,0.22)] space-y-3">
        {/* Fila superior: Buscador + Selector de vista + Acciones */}
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          <div className="relative flex-1 w-full xl:max-w-lg">
            <Search
              size={16}
              className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
            />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Buscar NV, cliente, transporte, guía o factura…"
              className="w-full pl-10 pr-9 py-2.5 rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white focus:border-orange-400 focus:ring-2 focus:ring-orange-100 text-[13.5px] text-slate-800 placeholder:text-slate-400 outline-none transition-all"
            />
            {buscando ? (
              <Loader2
                size={15}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-orange-500 animate-spin"
              />
            ) : q ? (
              <button
                type="button"
                onClick={() => setQ('')}
                aria-label="Limpiar búsqueda"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 transition-colors"
              >
                <X size={14} />
              </button>
            ) : null}
          </div>

          <div className="flex items-center justify-between sm:justify-end gap-2 flex-wrap">
            {/* Selector de vista: Compacta | Tarjetas | Kanban */}
            <div
              className="inline-flex items-center rounded-xl bg-slate-100 p-0.5 border border-slate-200/70"
              role="group"
              aria-label="Modo de visualización"
            >
              {[
                { id: 'compacta', label: 'Compacta', Icon: LayoutList },
                { id: 'tarjetas', label: 'Tarjetas', Icon: LayoutGrid },
                { id: 'kanban', label: 'Kanban', Icon: Kanban }
              ].map(({ id, label, Icon }) => {
                const active = viewMode === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => changeViewMode(id)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11.5px] font-bold transition-all ${
                      active
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    <Icon size={13} />
                    <span className="hidden sm:inline">{label}</span>
                  </button>
                );
              })}
            </div>

            <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1.5 text-[11.5px] font-semibold text-slate-600">
              <span
                className="w-1.5 h-1.5 rounded-full"
                style={{ background: enBusqueda ? '#ea580c' : '#2563eb' }}
              />
              {enBusqueda
                ? `${filtrada.length} resultado${filtrada.length !== 1 ? 's' : ''}`
                : `${filtrada.length} de ${lista.length} activas`}
            </span>

            <button
              type="button"
              onClick={onExportar}
              disabled={exportando}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-[12px] font-bold border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 active:scale-[0.98] disabled:opacity-60 transition-all"
              title="Descargar TODAS las N.V. (todas las columnas) a Excel"
            >
              {exportando ? (
                <Loader2 size={14} className="animate-spin" />
              ) : (
                <FileSpreadsheet size={14} />
              )}
              {exportando ? 'Exportando…' : 'Excel'}
            </button>

            <button
              type="button"
              onClick={() => cargar(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-[12px] font-semibold border border-slate-200 bg-white text-slate-600 hover:text-orange-600 hover:border-orange-200 hover:bg-orange-50/40 active:scale-[0.98] transition-all"
            >
              <RefreshCcw size={13} className={loading ? 'animate-spin' : ''} />
              Recargar
            </button>
          </div>
        </div>

        {/* Fila media: Estados + Urgencias SLA */}
        <div className="pt-2.5 border-t border-slate-100 flex flex-col gap-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            {!enBusqueda &&
              (() => {
                const items = ESTADOS_ACTIVOS.filter((e) => (conteo[e] || 0) > 0).map((e) => ({
                  value: e,
                  label: e,
                  color: colorFor(e),
                  count: conteo[e] || 0
                }));
                if (items.length === 0) return null;
                return (
                  <PillNavEstado
                    items={items}
                    active={filtro}
                    inline
                    onSelect={(e) => setFiltro(filtro === e ? 'Todos' : e)}
                  />
                );
              })()}

            {/* Chips de urgencia SLA */}
            <div className="flex items-center gap-1.5 flex-wrap">
              {[
                { id: 'todas', label: 'Todas', count: null, activeClass: 'bg-slate-900 text-white border-slate-900', idleClass: 'bg-white text-slate-600 border-slate-200 hover:border-slate-300' },
                { id: 'vencidas', label: 'Vencidas', count: urgenciaCounts.vencidas, activeClass: 'bg-red-600 text-white border-red-600', idleClass: 'bg-red-50/70 text-red-700 border-red-200 hover:bg-red-100' },
                { id: 'hoy', label: 'Vencen hoy', count: urgenciaCounts.hoy, activeClass: 'bg-amber-500 text-white border-amber-500', idleClass: 'bg-amber-50/80 text-amber-800 border-amber-200 hover:bg-amber-100' },
                { id: 'pausadas', label: 'Pausadas', count: urgenciaCounts.pausadas, activeClass: 'bg-violet-600 text-white border-violet-600', idleClass: 'bg-violet-50/80 text-violet-700 border-violet-200 hover:bg-violet-100' }
              ].map((pill) => {
                const active = filtroUrgencia === pill.id;
                return (
                  <button
                    key={pill.id}
                    type="button"
                    onClick={() =>
                      setFiltroUrgencia(active && pill.id !== 'todas' ? 'todas' : pill.id)
                    }
                    className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-bold transition-all ${
                      active ? pill.activeClass : pill.idleClass
                    }`}
                  >
                    <span>{pill.label}</span>
                    {pill.count !== null && (
                      <span
                        className={`rounded-full px-1.5 py-0.2 text-[10px] ${
                          active ? 'bg-white/20 text-white' : 'bg-white/80'
                        }`}
                      >
                        {pill.count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Desglose de transportes activos dentro de "En Ruta" */}
          {!enBusqueda && filtro === 'En Ruta' && enRutaCarriers.length > 0 && (
            <div className="rounded-xl border border-blue-100 bg-blue-50/40 px-3 py-2.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wide text-blue-800">
                  <Truck size={13} /> Transportes en Ruta ({porTipo.length})
                </span>
                {filtroTransporte !== 'Todos' && (
                  <button
                    type="button"
                    onClick={() => setFiltroTransporte('Todos')}
                    className="text-[11px] font-bold text-blue-700 hover:underline"
                  >
                    Ver todos
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => setFiltroTransporte('Todos')}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-bold transition-all ${
                    filtroTransporte === 'Todos'
                      ? 'bg-blue-600 border-blue-600 text-white shadow-sm'
                      : 'bg-white border-slate-200 text-slate-600 hover:border-blue-300'
                  }`}
                >
                  Todos ({porTipo.length})
                </button>
                {enRutaCarriers.map((c) => {
                  const active = filtroTransporte === c.key;
                  const theme = getTransportTheme(c.key === '__SIN_TRANSPORTE__' ? '' : c.label);
                  return (
                    <button
                      key={c.key}
                      type="button"
                      onClick={() => setFiltroTransporte(active ? 'Todos' : c.key)}
                      className="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-bold transition-all"
                      style={
                        active
                          ? {
                              backgroundColor: theme.dot,
                              borderColor: theme.dot,
                              color: '#ffffff',
                              boxShadow: '0 4px 12px -4px rgba(15,23,42,0.35)'
                            }
                          : {
                              backgroundColor: theme.bg,
                              borderColor: theme.border,
                              color: theme.text
                            }
                      }
                    >
                      <Truck size={11} />
                      <span>{c.label}</span>
                      <span
                        className="rounded-full px-1.5 text-[10px]"
                        style={{
                          backgroundColor: active ? 'rgba(255,255,255,0.22)' : 'rgba(255,255,255,0.75)'
                        }}
                      >
                        {c.count}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <FiltroTiposNV
            conteoTipos={conteoTipos}
            total={baseFiltrada.length}
            valor={filtroTipo}
            onChange={setFiltroTipo}
            enBusqueda={enBusqueda}
          />
        </div>
      </div>

      {(loading && !enBusqueda) || (buscando && !remoto) ? (
        <div className="py-16 flex justify-center">
          <Loader2 className="animate-spin text-orange-500" size={30} />
        </div>
      ) : filtrada.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white text-center py-14 text-slate-400 text-sm">
          {enBusqueda
            ? 'Sin N.V. que coincidan con la búsqueda.'
            : 'Sin N.V. activas para este filtro.'}
        </div>
      ) : (
        <div ref={listAnimRef}>
          {viewMode === 'kanban' ? (
            <NvKanbanBoard items={filtrada} onOpen={setSel} todayIso={todayIso} />
          ) : viewMode === 'tarjetas' ? (
            <div className="space-y-3">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {visibleRows.map((r) => (
                  <NvCardItem key={r.key} i={r} onOpen={setSel} todayIso={todayIso} />
                ))}
              </div>
              {visibleCount < filtrada.length && (
                <div ref={loadMoreRef} className="flex items-center justify-center py-4">
                  <div className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-[12px] font-semibold text-slate-500 shadow-sm">
                    <Loader2 size={14} className="animate-spin text-orange-500" />
                    Cargando más N.V...
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-2">
              {/* Cabecera de columnas en escritorio para la vista Compacta */}
              <div className="hidden lg:grid lg:grid-cols-[170px_minmax(0,1.35fr)_minmax(0,1fr)_minmax(0,1fr)_122px_138px_18px] items-center gap-3 px-4 py-1.5 text-[10px] font-extrabold uppercase tracking-[0.08em] text-slate-400">
                <span>N.V. / Canal</span>
                <span>Cliente / Vendedor</span>
                <span>Tipo / Asociada</span>
                <span>Transporte / Guía</span>
                <span className="text-right">Compromiso SLA</span>
                <span className="text-right">Estado</span>
                <span />
              </div>
              {visibleRows.map((r) => (
                <NvCompactRow key={r.key} i={r} onOpen={setSel} todayIso={todayIso} />
              ))}
              {visibleCount < filtrada.length && (
                <div ref={loadMoreRef} className="flex items-center justify-center py-4">
                  <div className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-[12px] font-semibold text-slate-500 shadow-sm">
                    <Loader2 size={14} className="animate-spin text-orange-500" />
                    Cargando más N.V...
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {sel && (
        <DetalleDrawer
          item={sel}
          puedeEscribir={puedeEscribir}
          puedeEliminar={puedeEliminar}
          puedeAprobarReapertura={puedeAprobarReapertura}
          opts={opts}
          onClose={() => setSel(null)}
          onSaved={(upd) => {
            setLista((ls) => ls.map((x) => (x.key === upd.key ? { ...x, ...upd } : x)));
            setRemoto((rs) => rs && rs.map((x) => (x.key === upd.key ? { ...x, ...upd } : x)));
          }}
          onDeleted={(del) => {
            setLista((ls) => ls.filter((x) => x.key !== del.key));
            setRemoto((rs) => rs && rs.filter((x) => x.key !== del.key));
          }}
        />
      )}
    </div>
  );
}

// ── Aviso emergente: N.V. sin cliente en el catálogo (canales reales) ────────
// El supervisor NO puede crear a ciegas: si la N.V. no está en el catálogo, se
// le pide actualizar la carga (Carga Masiva N.V PTM / ORANGE / FARMAPACK) para
// que los datos de cliente/vendedor/centro de costo sean los correctos.
function ClienteNoEncontradoModal({ canal, nv, onClose }) {
  const navigate = useNavigate();
  const canalLabel = (CANALES.find((c) => c.value === canal)?.label || canal || '').toUpperCase();
  return createPortal(
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4" onClick={onClose}>
      <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" />
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-sm bg-white rounded-2xl shadow-2xl overflow-hidden anim-fade-up"
      >
        <div className="px-6 pt-6 pb-5 text-center">
          <div className="w-14 h-14 rounded-2xl bg-amber-50 border border-amber-100 text-amber-500 flex items-center justify-center mx-auto mb-4">
            <AlertTriangle size={26} />
          </div>
          <h3 className="text-[16px] font-black text-gray-900">Cliente no encontrado</h3>
          <p className="mt-2 text-[13px] text-gray-500 leading-relaxed">
            La N.V. <strong className="text-gray-700">{nv}</strong> del canal{' '}
            <strong className="text-gray-700">{canalLabel}</strong> no está en el catálogo, por lo
            que no se pueden traer sus datos de cliente/vendedor/centro de costo.
          </p>
          <p className="mt-3 text-[13px] font-semibold text-gray-700 leading-relaxed">
            Realiza la actualización de la carga de N.V. para poder continuar.
          </p>
        </div>
        <div className="px-5 pb-5 flex flex-col gap-2">
          <button
            onClick={() => navigate('/inbound/data-import')}
            className="w-full py-3 rounded-xl text-white text-sm font-bold flex items-center justify-center gap-2 active:scale-[0.98] transition-transform"
            style={{ background: ACCENT }}
          >
            <UploadCloud size={16} /> Ir a Carga Masiva
          </button>
          <button
            onClick={onClose}
            className="w-full py-2.5 rounded-xl border border-gray-200 text-gray-600 text-sm font-semibold hover:bg-gray-50"
          >
            Cerrar
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}

function OperacionExistenteModal({
  item,
  puedeEscribir,
  puedeAprobarReapertura,
  motivo,
  onMotivoChange,
  onRequestReopen,
  requesting,
  onClose
}) {
  if (!item) return null;
  const isEntregada = item.estado === 'Entregado';
  const alertTitle = isEntregada
    ? 'ALERTA CRITICA: N.V. ENTREGADA Y BLOQUEADA'
    : 'ALERTA CRITICA: N.V. DUPLICADA DETECTADA';
  return (
    <PanelModal
      titulo={isEntregada ? 'N.V. entregada detectada' : 'N.V. ya registrada'}
      onClose={onClose}
      fullscreen
    >
      <div className="flex min-h-full flex-col bg-gradient-to-br from-slate-950 via-slate-900 to-slate-950 px-4 py-5 sm:px-8 sm:py-8">
        <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col justify-center gap-6">
          <div
            className={`rounded-[2rem] border-2 px-5 py-6 sm:px-8 sm:py-8 shadow-2xl ${isEntregada ? 'border-red-300 bg-red-50' : 'border-amber-300 bg-amber-50'}`}
          >
            <div
              className={`mb-5 rounded-2xl border px-4 py-4 sm:px-6 ${isEntregada ? 'border-red-200 bg-red-100 text-red-800' : 'border-amber-200 bg-amber-100 text-amber-800'}`}
            >
              <div className="text-lg sm:text-3xl font-black uppercase tracking-[0.18em] leading-tight text-center">
                {alertTitle}
              </div>
            </div>
            <div className="flex flex-col gap-5 sm:flex-row sm:items-start">
              <div
                className={`mt-0.5 flex h-20 w-20 shrink-0 items-center justify-center rounded-3xl ${isEntregada ? 'bg-red-100 text-red-700' : 'bg-amber-100 text-amber-700'}`}
              >
                {isEntregada ? <LockKeyhole size={34} /> : <AlertTriangle size={34} />}
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-2xl sm:text-5xl font-black uppercase leading-tight text-slate-900">
                  N.V. {item.nv} YA EXISTE EN EL SISTEMA
                </div>
                <div className="mt-4 text-base sm:text-2xl font-black uppercase text-slate-700 leading-relaxed">
                  Estado actual: <span className="text-slate-900">{item.estado}</span>.
                  {isEntregada
                    ? ' QUEDA BLOQUEADA PARA NO ALTERAR OTIF Y SLA UNA VEZ ENTREGADA.'
                    : ' EL FORMULARIO YA QUEDO EN MODO ACTUALIZACION PARA EVITAR GENERAR UN DUPLICADO.'}
                </div>
                {item.reabierta && (
                  <div className="mt-4 inline-flex items-center gap-2 rounded-full border border-orange-200 bg-orange-100 px-4 py-2 text-xs font-bold uppercase tracking-[0.14em] text-orange-700">
                    <Undo2 size={14} />
                    N.V. reabierta
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            {item.motivo_reapertura && (
              <div className="rounded-3xl border border-orange-200 bg-white px-5 py-4 shadow-xl">
                <div className="text-[11px] font-black uppercase tracking-[0.16em] text-orange-700">
                  Motivo de reapertura
                </div>
                <div className="mt-2 text-sm sm:text-base text-slate-700">
                  {item.motivo_reapertura}
                </div>
              </div>
            )}

            {item.pendingRequest && (
              <div className="rounded-3xl border border-amber-200 bg-white px-5 py-4 shadow-xl">
                <div className="text-[11px] font-black uppercase tracking-[0.16em] text-amber-700">
                  Solicitud pendiente
                </div>
                <div className="mt-2 text-sm sm:text-base font-semibold text-slate-800">
                  {item.pendingRequest.motivo}
                </div>
                <div className="mt-2 text-xs sm:text-sm text-slate-500">
                  Solicitada por {item.pendingRequest.solicitada_por_nombre || 'Usuario'} el{' '}
                  {soloFecha(item.pendingRequest.solicitada_at)}
                </div>
              </div>
            )}
          </div>

          {isEntregada && puedeEscribir && !item.pendingRequest && (
            <div className="rounded-[2rem] border border-slate-200 bg-white px-5 py-5 shadow-2xl sm:px-8 sm:py-6">
              <div className="flex items-center gap-3 text-base sm:text-xl font-black uppercase text-slate-800">
                <RefreshCcw size={20} className="text-orange-600" />
                Solicitar reapertura
              </div>
              <textarea
                value={motivo}
                onChange={(e) => onMotivoChange(e.target.value)}
                className="field-input mt-4 min-h-[160px] resize-y"
                placeholder="Observación obligatoria: explica por qué se necesita reabrir esta N.V. entregada..."
              />
              <button
                type="button"
                onClick={onRequestReopen}
                disabled={requesting}
                className="mt-4 w-full rounded-2xl bg-orange-500 px-4 py-4 text-base font-black uppercase tracking-[0.12em] text-white disabled:opacity-50"
              >
                {requesting ? 'Enviando solicitud...' : 'Enviar solicitud de reapertura'}
              </button>
            </div>
          )}

          {!puedeEscribir && isEntregada && !puedeAprobarReapertura && (
            <div className="rounded-3xl border border-slate-200 bg-white px-5 py-4 text-sm sm:text-base text-slate-500 shadow-xl">
              Necesitas permisos de gestión para solicitar la reapertura de esta N.V.
            </div>
          )}

          <div className="flex justify-center pt-2">
            <button
              onClick={onClose}
              className="min-w-[14rem] rounded-2xl border border-white/30 bg-white/10 px-6 py-3 text-sm sm:text-base font-black uppercase tracking-[0.12em] text-white backdrop-blur hover:bg-white/20"
            >
              Cerrar alerta
            </button>
          </div>
        </div>
      </div>
    </PanelModal>
  );
}

// ── Pestaña Ingresar (FormNV + store, port fiel del original) ────────────────
function TabIngresar({ puedeEscribir, puedeAprobarReapertura }) {
  const s = useFormNVStore();
  const [faltantesEntrega, setFaltantesEntrega] = useState(null);
  const [opts, setOpts] = useState(null);
  const [toastMsg, setToastMsg] = useState(null);
  const [vendedores, setVendedores] = useState([]);
  const [aviso, setAviso] = useState(null); // { canal, nv } → modal "cliente no encontrado"
  const [existingModal, setExistingModal] = useState(null);
  const [reopenReason, setReopenReason] = useState('');
  const [requestingReopen, setRequestingReopen] = useState(false);
  const [reopenRequests, setReopenRequests] = useState([]);
  const [editAccess, setEditAccess] = useState(null);
  const [stateAccess, setStateAccess] = useState(null);
  useEffect(() => {
    opciones()
      .then(setOpts)
      .catch(() => {});
  }, []);
  useEffect(() => {
    fetchVendedores()
      .then(setVendedores)
      .catch(() => setVendedores([]));
  }, []);
  useEffect(() => {
    if (!toastMsg) return undefined;
    const t = setTimeout(() => setToastMsg(null), 3000);
    return () => clearTimeout(t);
  }, [toastMsg]);

  const currentLookup = s.lookupResult?.found ? s.lookupResult : null;
  const currentLocked = currentLookup?.data?.estado === 'Entregado';
  const currentPendingRequest = reopenRequests.find((req) => req.estado === 'PENDIENTE') || null;
  const currentStatusBundleChanged = useMemo(() => {
    if (s.mode !== 'update' || !currentLookup?.data) return false;
    return (
      String(s.estado || '') !== String(currentLookup.data.estado || '') ||
      Boolean(s.urgente) !== Boolean(currentLookup.data.urgente) ||
      String(s.fechaFacturacion || '') !==
        String(soloFecha(currentLookup.data.fecha_facturacion) || '') ||
      String(s.fechaDespacho || '') !== String(soloFecha(currentLookup.data.fecha_despacho) || '')
    );
  }, [s.mode, s.estado, s.urgente, s.fechaFacturacion, s.fechaDespacho, currentLookup?.data]);
  const currentCanSubmitRestrictedUpdate =
    s.mode === 'update' &&
    editAccess?.permitida === false &&
    stateAccess?.permitida === true &&
    currentStatusBundleChanged;

  useEffect(() => {
    let cancelled = false;
    if (!currentLookup?.row || !puedeEscribir) {
      setEditAccess(null);
      setStateAccess(null);
      return undefined;
    }
    Promise.all([
      puedeEditarOperacion(currentLookup.row),
      puedeCambiarEstadoOperacion(
        currentLookup.row,
        s.estado || currentLookup?.data?.estado || null
      )
    ])
      .then(([editResult, stateResult]) => {
        if (!cancelled) {
          setEditAccess(editResult);
          setStateAccess(stateResult);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setEditAccess({
            permitida: false,
            message: 'No se pudo validar el acceso IAM para esta N.V.'
          });
          setStateAccess({
            permitida: false,
            message: 'No se pudo validar la transición de estado.'
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [currentLookup?.row, currentLookup?.data?.estado, puedeEscribir, s.estado]);

  const loadReopenRequests = useCallback(async (operacionId) => {
    if (!operacionId) {
      setReopenRequests([]);
      return [];
    }
    try {
      const rows = await listarSolicitudesReapertura(operacionId);
      setReopenRequests(rows);
      return rows;
    } catch {
      setReopenRequests([]);
      return [];
    }
  }, []);

  const openExistingModal = useCallback(
    (baseItem, requests = reopenRequests) => {
      if (!baseItem) return;
      const pendingRequest = requests.find((req) => req.estado === 'PENDIENTE') || null;
      setExistingModal({ ...baseItem, pendingRequest });
    },
    [reopenRequests]
  );

  const syncFoundResult = useCallback(
    async (r) => {
      s.patch({ lookupResult: { found: true, row: r.row, data: r.data } });
      s.applyFound(r.data);
      const requireOrange = s.canal === 'ptm' && esClienteOrange(r.data?.cliente);
      s.patch({
        orangeAssociationRequired: requireOrange,
        orangeAssociationError: '',
        orangeAssociationData: null,
        orangeAssociationNv: r.data?.nv_orange || ''
      });
      if (requireOrange && r.data?.nv_orange) await hydrateOrangeAssociation(r.data.nv_orange);
    },
    [s]
  );

  useEffect(() => {
    if (!currentLookup?.row) {
      setReopenRequests([]);
      return;
    }
    loadReopenRequests(currentLookup.row);
  }, [currentLookup?.row, loadReopenRequests]);

  const getCommercialFallback = useCallback(() => {
    const st = useFormNVStore.getState();
    const af = st.lookupResult?.found ? st.lookupResult.data : st.lookupResult?.autoFill;
    return {
      vendedor: af?.vendedor || '',
      ccosto: af?.ccosto || af?.centro_costo || '',
      centro_costo: af?.centro_costo || af?.ccosto || '',
      division: af?.division || ''
    };
  }, []);

  const hydrateOrangeAssociation = useCallback(
    async (orangeNv) => {
      const nv = String(orangeNv || '').trim();
      if (!nv) {
        s.patch({
          orangeAssociationNv: '',
          orangeAssociationData: null,
          orangeAssociationLoading: false,
          orangeAssociationError: ''
        });
        return null;
      }
      s.patch({
        orangeAssociationNv: nv,
        orangeAssociationLoading: true,
        orangeAssociationError: ''
      });
      try {
        const data = await lookupOrangeAssociation(nv, getCommercialFallback());
        if (!data) {
          s.patch({
            orangeAssociationData: null,
            orangeAssociationLoading: false,
            orangeAssociationError: 'No encontramos esa N.V. en el catálogo Orange.'
          });
          return null;
        }
        s.patch({
          orangeAssociationData: data,
          orangeAssociationLoading: false,
          orangeAssociationError: ''
        });
        return data;
      } catch (error) {
        s.patch({
          orangeAssociationData: null,
          orangeAssociationLoading: false,
          orangeAssociationError: 'No se pudo validar la N.V. Orange asociada.'
        });
        return null;
      }
    },
    [getCommercialFallback, s]
  );

  const handleLookup = async () => {
    const nv = String(s.nv || '').trim();
    if (!nv) return;
    s.patch({ lookupLoading: true, submitResult: null, errors: [] });
    const r = await lookup(s.canal, nv);
    if (r.found) {
      await syncFoundResult(r);
      const requests = r.data?.estado === 'Entregado' ? await loadReopenRequests(r.row) : [];
      if (ESTADOS_DUPLICADO.includes(r.data?.estado)) {
        openExistingModal(
          {
            id: r.row,
            canal: s.canal,
            nv,
            estado: r.data?.estado,
            reabierta: r.data?.reabierta === true,
            motivo_reapertura: r.data?.motivo_reapertura || ''
          },
          requests
        );
      }
    } else if (s.canal !== 'varios' && !r.autoFill?.cliente) {
      s.patch({
        lookupLoading: false,
        lookupResult: null,
        mode: 'idle',
        orangeAssociationRequired: false,
        orangeAssociationNv: '',
        orangeAssociationData: null,
        orangeAssociationError: ''
      });
      setAviso({ canal: s.canal, nv });
      return;
    } else {
      setExistingModal(null);
      setReopenRequests([]);
      s.patch({ lookupResult: { found: false, autoFill: r.autoFill } });
      s.applyNew(r.autoFill || {});
      const requireOrange = s.canal === 'ptm' && esClienteOrange(r.autoFill?.cliente);
      s.patch({
        orangeAssociationRequired: requireOrange,
        orangeAssociationNv: '',
        orangeAssociationData: null,
        orangeAssociationError: ''
      });
    }
    s.patch({ lookupLoading: false });
  };

  const handleRequestReopen = async () => {
    const operacionId = currentLookup?.row || existingModal?.id;
    const motivo = String(reopenReason || '').trim();
    if (!operacionId) return;
    if (!motivo) {
      s.patch({
        submitResult: { success: false, message: 'Debes indicar el motivo de la reapertura.' }
      });
      return;
    }
    setRequestingReopen(true);
    const res = await solicitarReapertura(operacionId, motivo);
    setRequestingReopen(false);
    if (!res.ok) {
      const message = res.message || res.error || 'No se pudo solicitar la reapertura.';
      s.patch({ submitResult: { success: false, message } });
      setToastMsg({ type: 'error', message });
      return;
    }
    const requests = await loadReopenRequests(operacionId);
    setReopenReason('');
    if (currentLookup?.data) {
      openExistingModal(
        {
          id: currentLookup.row,
          canal: s.canal,
          nv: s.nv,
          estado: currentLookup.data.estado,
          reabierta: currentLookup.data.reabierta === true,
          motivo_reapertura: currentLookup.data.motivo_reapertura || ''
        },
        requests
      );
    }
    s.patch({
      submitResult: { success: true, message: res.message || 'Solicitud de reapertura enviada.' }
    });
    setToastMsg({ type: 'success', message: res.message || 'Solicitud de reapertura enviada.' });
  };

  const handleSubmit = async () => {
    const st = useFormNVStore.getState();
    if (st.mode === 'idle' || st.valorFacturaInvalido) return;

    // PR-016 · Preflight centralizado (módulo puro + testeable). Extrae todas
    // las validaciones que vivían inline aquí: estado, pausa Shipping, IAM,
    // N.V. entregada y asociación Orange.
    const preflight = preflightGuardar(st, {
      originalShippingSubestado: currentLookup?.data?.shipping_subestado || '',
      estadoOriginal: currentLookup?.data?.estado || '',
      editAccess,
      canSubmitRestrictedUpdate: currentCanSubmitRestrictedUpdate,
      autoFill: st.lookupResult?.found ? st.lookupResult.data : st.lookupResult?.autoFill
    });
    if (!preflight.ok) {
      const prob = primerProblema(preflight);
      if (prob.code === 'ENTREGA_DATOS_REQUERIDOS') {
        setFaltantesEntrega(prob.faltantes);
        return;
      }
      st.patch({ submitResult: { success: false, message: prob.message } });
      if (prob.code === 'IAM_DENEGADO') {
        setToastMsg({ type: 'error', message: prob.message });
      }
      if (prob.code === 'NV_ENTREGADA' && st.lookupResult?.row) {
        const requests = await loadReopenRequests(st.lookupResult.row);
        openExistingModal(
          {
            id: st.lookupResult.row,
            canal: st.canal,
            nv: st.nv,
            estado: st.lookupResult.data.estado,
            reabierta: st.lookupResult.data.reabierta === true,
            motivo_reapertura: st.lookupResult.data.motivo_reapertura || ''
          },
          requests
        );
      }
      return;
    }

    st.patch({ submitting: true, submitResult: null });
    const af = st.lookupResult?.found ? st.lookupResult.data : st.lookupResult?.autoFill;
    const orangeData = st.orangeAssociationData;
    const originalShippingSubestado = currentLookup?.data?.shipping_subestado || '';
    const shippingPauseChanged =
      st.mode === 'update' &&
      String(st.shippingSubestado || '') !== String(originalShippingSubestado);
    const rawPayload = {
      id: st.mode === 'update' ? st.lookupResult?.row : null,
      mode: st.mode,
      canal: st.canal,
      nv: st.nv,
      cliente: orangeData?.cliente || af?.cliente || '',
      vendedor: orangeData?.vendedor || af?.vendedor || '',
      division: orangeData?.division || af?.division || '',
      centro_costo: orangeData?.ccosto || af?.ccosto || af?.centro_costo || '',
      nvOrangeAsociada: st.orangeAssociationRequired ? st.orangeAssociationNv : af?.nv_orange || '',
      estado: st.estado,
      urgente: st.urgente,
      tipoDespacho: st.tipoDespacho,
      ...(st.mode === 'create' ? { tipoNv: st.tipoNv } : {}),
      transportista: st.transportista,
      fechaCompromiso: st.fechaCompromiso,
      fechaAprobacion: st.fechaAprobacion,
      fechaAprobacionReal: st.fechaAprobacionReal,
      fechaFacturacion: st.fechaFacturacion,
      fechaDespacho: st.fechaDespacho,
      factura: st.factura,
      guia: st.guia,
      bultos: st.bultos,
      valorFactura: st.valorFactura,
      numeroEnvio: st.numeroEnvio,
      incidencia: st.incidencia,
      estadoIncidencia: st.incidencia ? st.estadoIncidencia || 'ABIERTA' : '',
      observacionesIncidencia: st.observacionesIncidencia,
      variosTipo: st.variosTipo,
      variosCliente: st.variosCliente,
      variosVendedor: st.variosVendedor,
      variosDivision: st.variosDivision,
      variosCcosto: st.variosCcosto
    };
    // PR-016 · Data quality + Optimistic version: normalizamos el payload
    // (NV, fechas, números, textos) y adjuntamos la versión que cargamos.
    const payload = {
      ...sanitizePayload(rawPayload),
      version: versionDeRow(currentLookup?.data || null)
    };
    const res = await guardar(payload);
    useFormNVStore.getState().patch({ submitting: false });
    const serverMissing = !res.ok && faltantesEntregaServidor(res.message || res.error);
    if (serverMissing) { setFaltantesEntrega(serverMissing); return; }

    // PR-016 · Fase D (version obligatoria): la RPC exige la versión actual.
    // Se recarga el lookup (que trae row_version) y se avisa sin cerrar modal.
    if (res.version_required) {
      const found = await lookup(st.canal, st.nv);
      if (found.found) await syncFoundResult(found);
      const verMsg =
        res.message ||
        res.error ||
        'Esta N.V. requiere la versión actual para editarse. Recarga la ficha e inténtalo de nuevo.';
      useFormNVStore.getState().patch({
        submitResult: { success: false, message: verMsg }
      });
      setToastMsg({ type: 'error', message: verMsg });
      return;
    }

    // PR-016 · Conflicto de versión: otro operador modificó la N.V. mientras
    // se editaba. NO se pisa su cambio: se recarga el lookup y se avisa SIN
    // cerrar el modal ni perder lo editado, mostrando QUÉ cambió el otro y
    // QUÉ tenía editado el usuario (UX de conflicto, no solo "inténtalo otra vez").
    if (res.conflict) {
      const loadedData = currentLookup?.data || null;
      const found = await lookup(st.canal, st.nv);
      if (found.found) await syncFoundResult(found);
      const conflictMsg =
        res.message ||
        res.error ||
        'Otra persona modificó esta N.V. mientras la editabas. Revisa los datos e intenta guardar de nuevo.';
      const diff = diffNvConflict(loadedData, found.data || null, rawPayload);
      useFormNVStore.getState().patch({
        submitResult: {
          success: false,
          message: conflictMsg,
          diff
        }
      });
      setToastMsg({ type: 'error', message: conflictMsg });
      return;
    }

    if (res.ok) {
      if (shippingPauseChanged && payload.id) {
        const pauseResult = await gestionarPausaShipping(
          payload.id,
          st.shippingSubestado || null,
          st.shippingPausaMotivo || ''
        );
        if (!pauseResult.ok) {
          const pauseMessage =
            pauseResult.message ||
            pauseResult.error ||
            'Los datos se guardaron, pero no se pudo actualizar la pausa Shipping.';
          useFormNVStore.getState().patch({
            submitResult: { success: false, message: pauseMessage }
          });
          setToastMsg({ type: 'error', message: pauseMessage });
          return;
        }
      }
      setExistingModal(null);
      setReopenRequests([]);
      setToastMsg({
        type: 'success',
        message: `NV ${normNVLocal(payload.nv)} ${payload.mode === 'update' ? 'actualizada' : 'creada'}`
      });
      useFormNVStore.getState().reset();
      return;
    }

    let message = res.message || res.error || 'No se pudo guardar';
    if (res.duplicate || res.locked) {
      const found = await lookup(st.canal, st.nv);
      if (found.found) {
        await syncFoundResult(found);
        const requests =
          found.data?.estado === 'Entregado' ? await loadReopenRequests(found.row) : [];
        openExistingModal(
          {
            id: found.row,
            canal: st.canal,
            nv: st.nv,
            estado: found.data.estado,
            reabierta: found.data.reabierta === true,
            motivo_reapertura: found.data.motivo_reapertura || ''
          },
          requests
        );
      }
    }
    useFormNVStore.getState().patch({ submitResult: { success: false, message } });
    setToastMsg({ type: 'error', message });
  };

  return (
    <div className="pb-24">
      {faltantesEntrega && <EntregaIncompletaModal faltantes={faltantesEntrega} onClose={() => setFaltantesEntrega(null)} />}
      <FormNV
        options={opts}
        transportistasOpts={opts?.transportistas || []}
        vendedoresMaestro={vendedores}
        onLookup={handleLookup}
        onLookupOrange={hydrateOrangeAssociation}
        canRequestReopen={puedeEscribir}
        onOpenReopen={() =>
          openExistingModal({
            id: currentLookup?.row,
            canal: s.canal,
            nv: s.nv,
            estado: currentLookup?.data?.estado,
            reabierta: currentLookup?.data?.reabierta === true,
            motivo_reapertura: currentLookup?.data?.motivo_reapertura || ''
          })
        }
        latestReopenRequest={currentPendingRequest}
      />
      {aviso && (
        <ClienteNoEncontradoModal
          canal={aviso.canal}
          nv={aviso.nv}
          onClose={() => setAviso(null)}
        />
      )}
      {existingModal && (
        <OperacionExistenteModal
          item={existingModal}
          puedeEscribir={puedeEscribir}
          puedeAprobarReapertura={puedeAprobarReapertura}
          motivo={reopenReason}
          onMotivoChange={setReopenReason}
          onRequestReopen={handleRequestReopen}
          requesting={requestingReopen}
          onClose={() => setExistingModal(null)}
        />
      )}
      {s.mode !== 'idle' && (
        <div className="fixed bottom-0 left-0 right-0 z-30 bg-white/95 backdrop-blur border-t border-slate-200 px-4 py-3">
          <div className="max-w-2xl mx-auto flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <span className="text-xs text-slate-400">
              Canal <b className="text-slate-600 uppercase">{s.canal}</b> · N°{' '}
              <b className="text-slate-600">{s.nv || '—'}</b>
            </span>
            <div className="flex items-center gap-2">
              {s.mode === 'update' &&
                editAccess?.permitida === false &&
                !currentCanSubmitRestrictedUpdate && (
                  <div className="px-3 py-2 rounded-xl border border-rose-200 bg-rose-50 text-rose-700 text-xs font-semibold">
                    {editAccess.message || 'Sin acceso IAM para editar esta N.V.'}
                  </div>
                )}
              {s.mode === 'update' &&
                editAccess?.permitida === false &&
                currentCanSubmitRestrictedUpdate && (
                  <div className="px-3 py-2 rounded-xl border border-amber-200 bg-amber-50 text-amber-700 text-xs font-semibold">
                    {stateAccess?.message ||
                      'Tienes permiso para cambiar estado, pero no para editar otros campos de esta N.V.'}
                  </div>
                )}
              {currentLocked && puedeEscribir && (
                <button
                  onClick={() =>
                    openExistingModal({
                      id: currentLookup?.row,
                      canal: s.canal,
                      nv: s.nv,
                      estado: currentLookup?.data?.estado,
                      reabierta: currentLookup?.data?.reabierta === true,
                      motivo_reapertura: currentLookup?.data?.motivo_reapertura || '',
                      pendingRequest: currentPendingRequest
                    })
                  }
                  className="px-4 py-2.5 rounded-xl border border-orange-200 bg-orange-50 text-orange-700 font-black text-sm flex items-center gap-2"
                >
                  <RefreshCcw size={16} />
                  Solicitar reapertura
                </button>
              )}
              <button
                onClick={handleSubmit}
                disabled={
                  s.submitting ||
                  s.valorFacturaInvalido ||
                  currentLocked ||
                  (s.mode === 'update' &&
                    editAccess?.permitida === false &&
                    !currentCanSubmitRestrictedUpdate)
                }
                className="px-6 py-2.5 rounded-xl bg-orange-500 text-white font-black text-sm hover:bg-orange-600 disabled:opacity-50 flex items-center gap-2"
              >
                {s.submitting ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
                {currentLocked
                  ? 'N.V. bloqueada'
                  : s.mode === 'update' &&
                      editAccess?.permitida === false &&
                      !currentCanSubmitRestrictedUpdate
                    ? 'Sin acceso IAM'
                    : s.mode === 'update'
                      ? 'Actualizar N.V.'
                      : 'Crear N.V.'}
              </button>
            </div>
          </div>
        </div>
      )}
      <Toast toast={toastMsg} />
    </div>
  );
}

// ── Módulo ───────────────────────────────────────────────────────────────────
// Solo administradores y personal explícitamente habilitado pueden ELIMINAR
// N.V. (borrado destructivo). El resto de escrituras usa manage_panel. Debe
// coincidir con el gate de BD `_panel_puede_eliminar_nv()` (migración 099).
const EMAILS_ELIMINAR_NV = ['angelica@ptm.cl'];
function puedeEliminarNV(user) {
  if (!user) return false;
  return (
    user.rol === 'ADMIN' ||
    user.es_admin_delegado === true ||
    EMAILS_ELIMINAR_NV.includes((user.email || '').trim().toLowerCase())
  );
}

export default function PanelIngresar() {
  const { hasPermission, hasFunctionAccess, user } = useAuth();
  const puedeEscribir = hasFunctionAccess('panel.nv.entry.edit', ['manage_panel']);
  const puedeAprobarReapertura =
    hasPermission('approve_panel_reopen_nv') || hasPermission('manage_roles');
  const puedeEliminar = hasFunctionAccess('panel.nv.entry.delete', puedeEliminarNV(user));
  const puedeVerInforme = puedeVerInformeDiario(user);
  const [tab, setTab] = useState('buscar');

  const navContainerRef = useRef(null);
  const indicatorRef = useRef(null);
  const tabBtnRefs = useRef({});
  const contentRef = useRef(null);
  const hasMountedIndicator = useRef(false);

  const TABS = useMemo(
    () => [
      {
        v: 'buscar',
        label: 'Buscar',
        hint: 'Seguimiento y consulta',
        icon: Search,
        accent: '#2563eb'
      },
      {
        v: 'ingresar',
        label: 'Ingresar',
        hint: 'Registro operativo',
        icon: Sparkles,
        accent: ACCENT
      },
      ...(puedeVerInforme
        ? [
            {
              v: 'informe',
              label: 'Informe diario',
              hint: 'Estados y vencimientos',
              icon: FileSpreadsheet,
              accent: '#0f766e'
            }
          ]
        : [])
    ],
    [puedeVerInforme]
  );

  const activeTabMeta = TABS.find((t) => t.v === tab) || TABS[0];

  // Animación GSAP del indicador deslizante de pestaña activa
  const moveIndicator = useCallback(
    (animate = true) => {
      const container = navContainerRef.current;
      const indicator = indicatorRef.current;
      const btn = tabBtnRefs.current[tab];
      if (!container || !indicator || !btn) return;
      const x = btn.offsetLeft;
      const y = btn.offsetTop;
      const width = btn.offsetWidth;
      const height = btn.offsetHeight;
      if (!animate) {
        gsap.set(indicator, { x, y, width, height, opacity: 1 });
      } else {
        gsap.to(indicator, {
          x,
          y,
          width,
          height,
          opacity: 1,
          duration: 0.38,
          ease: 'power3.out',
          overwrite: 'auto'
        });
      }
    },
    [tab]
  );

  useLayoutEffect(() => {
    moveIndicator(hasMountedIndicator.current);
    hasMountedIndicator.current = true;
    const onResize = () => moveIndicator(false);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [moveIndicator, TABS.length]);

  // Animación GSAP de entrada suave del contenido al cambiar de pestaña
  useEffect(() => {
    if (!contentRef.current) return;
    const ctx = gsap.context(() => {
      gsap.fromTo(
        contentRef.current,
        { opacity: 0, y: 10 },
        { opacity: 1, y: 0, duration: 0.32, ease: 'power2.out', clearProps: 'transform' }
      );
    }, contentRef);
    return () => ctx.revert();
  }, [tab]);

  const handleSelectTab = (nextTab) => {
    const iconEl = tabBtnRefs.current[nextTab]?.querySelector('[data-tab-icon]');
    if (iconEl) {
      gsap.fromTo(
        iconEl,
        { scale: 0.84, rotate: -6 },
        { scale: 1, rotate: 0, duration: 0.42, ease: 'back.out(2.2)' }
      );
    }
    setTab(nextTab);
  };

  const handleHoverTab = (tabKey, entering) => {
    const iconEl = tabBtnRefs.current[tabKey]?.querySelector('[data-tab-icon]');
    if (!iconEl) return;
    gsap.to(iconEl, {
      scale: entering ? 1.09 : 1,
      y: entering ? -1 : 0,
      duration: 0.22,
      ease: 'power2.out',
      overwrite: 'auto'
    });
  };

  return (
    <div className="space-y-4">
      <div className="inline-flex w-full sm:w-auto max-w-full rounded-2xl border border-slate-200/90 bg-white/95 p-1.5 shadow-[0_14px_34px_-24px_rgba(15,23,42,0.28)]">
        <div
          ref={navContainerRef}
          className="relative grid w-full sm:w-auto gap-1.5 rounded-xl bg-slate-100/80 p-1"
          style={{ gridTemplateColumns: `repeat(${TABS.length}, minmax(0, 1fr))` }}
          role="tablist"
          aria-label="Flujos de Ingresar N.V."
        >
          {/* Indicador deslizante animado por GSAP */}
          <div
            ref={indicatorRef}
            aria-hidden="true"
            className="pointer-events-none absolute top-0 left-0 rounded-xl bg-white shadow-[0_8px_22px_-12px_rgba(15,23,42,0.35)] border opacity-0"
            style={{ borderColor: `${activeTabMeta.accent}30` }}
          >
            <div
              className="absolute inset-x-4 top-0 h-[2.5px] rounded-full transition-colors duration-300"
              style={{ background: activeTabMeta.accent }}
            />
          </div>

          {TABS.map((t) => {
            const Icon = t.icon;
            const active = tab === t.v;
            return (
              <button
                key={t.v}
                ref={(el) => {
                  tabBtnRefs.current[t.v] = el;
                }}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => handleSelectTab(t.v)}
                onMouseEnter={() => handleHoverTab(t.v, true)}
                onMouseLeave={() => handleHoverTab(t.v, false)}
                className={`relative z-10 flex items-center gap-2.5 sm:gap-3 rounded-xl px-3.5 sm:px-5 py-2.5 text-left transition-colors duration-200 cursor-pointer select-none ${
                  active ? 'text-slate-900' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <span
                  data-tab-icon
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border transition-colors duration-200"
                  style={
                    active
                      ? {
                          borderColor: `${t.accent}30`,
                          color: t.accent,
                          background: `${t.accent}12`
                        }
                      : {
                          borderColor: 'rgba(203, 213, 225, 0.7)',
                          color: '#64748b',
                          background: 'rgba(255, 255, 255, 0.85)'
                        }
                  }
                >
                  <Icon size={17} />
                </span>
                <span className="min-w-0">
                  <span className="block whitespace-nowrap text-[13.5px] font-extrabold tracking-tight leading-tight">
                    {t.label}
                  </span>
                  <span
                    className={`hidden sm:block whitespace-nowrap text-[11px] leading-tight mt-0.5 ${
                      active ? 'text-slate-500' : 'text-slate-400'
                    }`}
                  >
                    {t.hint}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div ref={contentRef}>
        {tab === 'buscar' && (
          <TabBuscar
            puedeEscribir={puedeEscribir}
            puedeEliminar={puedeEliminar}
            puedeAprobarReapertura={puedeAprobarReapertura}
          />
        )}
        {tab === 'ingresar' && (
          <TabIngresar
            puedeEscribir={puedeEscribir}
            puedeAprobarReapertura={puedeAprobarReapertura}
          />
        )}
        {tab === 'informe' && puedeVerInforme && <InformeDiarioNV />}
      </div>
    </div>
  );
}
