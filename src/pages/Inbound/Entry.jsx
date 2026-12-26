import { useState, useEffect, useRef } from 'react';
import {
  PackagePlus,
  QrCode,
  Trash2,
  Save,
  Wifi,
  WifiOff,
  Box,
  AlertCircle,
  Loader2,
  AlertTriangle,
  Camera,
  ScanLine,
  MapPin,
  Barcode,
  CheckCircle2
} from 'lucide-react';
import { supabase } from '../../supabase';
import { useAuth } from '../../context/AuthContext';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { enqueueSyncItem } from '../../lib/syncManager';
import gsap from 'gsap';
import { useGSAP } from '@gsap/react';
import { toast } from 'sonner';
import { useRealtimeTable } from '../../hooks/useRealtimeTable';
import useBarcodeScanner from '../../hooks/useBarcodeScanner';
import ConfirmarUbicaciones from './ConfirmarUbicaciones';
import '../Quality/qualityPremium.css';

const Entry = () => {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [queue, setQueue] = useState([]);
  const [confirmingSave, setConfirmingSave] = useState(false);
  const [isOnline, setIsOnline] = useState(true);
  const [loadingDesc, setLoadingDesc] = useState(false);
  const [error, setError] = useState(null);
  const [ubicacionWarning, setUbicacionWarning] = useState(null);

  // Refs for animations
  const containerRef = useRef(null);
  const formRef = useRef(null);
  const listRef = useRef(null);
  const queueItemsRef = useRef([]);

  // Put Away solo registra referencias visuales; no altera el inventario.
  useRealtimeTable('wms_ubicaciones', [['putaway_visual'], ['warehouse-data']]);

  // Form State
  const [form, setForm] = useState({
    ubicacion: '',
    codigo: '',
    serie: '',
    partida: '',
    pieza: '',
    fecha_vencimiento: '',
    talla: '',
    color: '',
    descripcion: ''
  });

  const codigoInputRef = useRef(null);

  // Initial Animation
  useGSAP(
    () => {
      gsap.from(containerRef.current, {
        y: 20,
        opacity: 0,
        duration: 0.4,
        ease: 'power3.out',
        clearProps: 'all'
      });
    },
    { scope: containerRef }
  );

  // Queue Item Animation (Enter)
  useEffect(() => {
    if (queue.length > 0) {
      const firstItem = queueItemsRef.current[0];
      if (firstItem) {
        gsap.fromTo(
          firstItem,
          { y: -20, opacity: 0, scale: 0.95 },
          { y: 0, opacity: 1, scale: 1, duration: 0.4, ease: 'back.out(1.7)' }
        );
      }
    }
  }, [queue.length]);

  useEffect(() => {
    const goOnline = () => setIsOnline(true);
    const goOffline = () => setIsOnline(false);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    setIsOnline(navigator.onLine);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
    };
  }, []);

  // Cargar cola local al inicio
  useEffect(() => {
    const saved = localStorage.getItem('wms_entry_queue');
    if (saved) {
      try {
        const savedItems = JSON.parse(saved);
        setQueue(
          savedItems.map((item) => ({
            ...item,
            id:
              typeof item.id === 'string' &&
              /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
                item.id
              )
                ? item.id
                : globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random()}`
          }))
        );
      } catch (_) {
        console.error('Entry data load error:', _);
      }
    }
  }, []);

  // Guardar cola al cambiar
  useEffect(() => {
    localStorage.setItem('wms_entry_queue', JSON.stringify(queue));
  }, [queue]);

  // ── BÚSQUEDA DE DESCRIPCIÓN (fix: useRef para evitar reset por re-renders) ──
  const descCacheRef = useRef(new Map()); // Caché local SKU → descripción
  const descAbortRef = useRef(null); // AbortController para cancelar fetch anterior
  const descTimerRef = useRef(null); // Timer del debounce
  const lastCodigoRef = useRef(''); // Último código procesado

  useEffect(() => {
    const codigo = form.codigo;

    // Limpiar timer anterior (debounce manual con ref, inmune a re-renders)
    if (descTimerRef.current) clearTimeout(descTimerRef.current);

    // Si código vacío o muy corto, limpiar
    if (!codigo || codigo.length < 3) {
      setLoadingDesc(false);
      if (lastCodigoRef.current && !codigo) {
        setForm((prev) => ({ ...prev, descripcion: '' }));
        setError(null);
      }
      lastCodigoRef.current = codigo;
      return;
    }

    // Si ya buscamos este código, no repetir
    if (codigo === lastCodigoRef.current) return;

    // Revisar caché primero (instantáneo)
    if (descCacheRef.current.has(codigo)) {
      const cached = descCacheRef.current.get(codigo);
      setForm((prev) => ({ ...prev, descripcion: cached || '' }));
      setError(cached ? null : 'SKU NO ENCONTRADO');
      setLoadingDesc(false);
      lastCodigoRef.current = codigo;
      return;
    }

    // Debounce: esperar 400ms después de último cambio
    descTimerRef.current = setTimeout(async () => {
      // Cancelar request anterior si existe
      if (descAbortRef.current) descAbortRef.current.abort();
      const controller = new AbortController();
      descAbortRef.current = controller;

      setLoadingDesc(true);
      setError(null);

      try {
        // 1. Buscar en matriz de códigos (tiene índice PK, muy rápido)
        const { data } = await supabase
          .from('tms_matriz_codigos')
          .select('producto')
          .eq('codigo_producto', codigo)
          .maybeSingle()
          .abortSignal(controller.signal);

        if (controller.signal.aborted) return;

        if (data?.producto) {
          descCacheRef.current.set(codigo, data.producto);
          setForm((prev) =>
            prev.codigo === codigo ? { ...prev, descripcion: data.producto } : prev
          );
          lastCodigoRef.current = codigo;
          setLoadingDesc(false);
          return;
        }

        // 2. Fallback: buscar en wms_ubicaciones
        const { data: dataWms } = await supabase
          .from('wms_ubicaciones')
          .select('descripcion')
          .eq('codigo', codigo)
          .limit(1)
          .maybeSingle()
          .abortSignal(controller.signal);

        if (controller.signal.aborted) return;

        if (dataWms?.descripcion) {
          descCacheRef.current.set(codigo, dataWms.descripcion);
          setForm((prev) =>
            prev.codigo === codigo ? { ...prev, descripcion: dataWms.descripcion } : prev
          );
        } else {
          descCacheRef.current.set(codigo, '');
          setForm((prev) => (prev.codigo === codigo ? { ...prev, descripcion: '' } : prev));
          setError('SKU NO ENCONTRADO');
        }

        lastCodigoRef.current = codigo;
      } catch (err) {
        if (err?.name === 'AbortError') return; // Cancelado intencionalmente
        console.error('Desc lookup error:', err);
      } finally {
        if (!controller.signal.aborted) setLoadingDesc(false);
      }
    }, 400);

    return () => {
      if (descTimerRef.current) clearTimeout(descTimerRef.current);
      // Abortar también el request en vuelo al desmontar/cambiar de código
      // (evita setState tras unmount → warning de React).
      if (descAbortRef.current) descAbortRef.current.abort();
    };
  }, [form.codigo]);

  const { startScan, isScanning } = useBarcodeScanner();
  const ubicacionInputRef = useRef(null);

  const validateUbicacionValue = async (rawVal) => {
    const ubicacionNormalizada = String(rawVal || '').trim().toUpperCase();
    if (!ubicacionNormalizada || ubicacionNormalizada.length < 3) {
      setUbicacionWarning(null);
      return;
    }

    try {
      const { data, error: queryError } = await supabase
        .from('wms_ubicaciones_maestras')
        .select('ubicacion')
        .eq('ubicacion', ubicacionNormalizada)
        .eq('activo', true)
        .limit(1)
        .maybeSingle();

      if (queryError) {
        console.error('Ubicacion validation error:', queryError);
        return;
      }

      if (!data) {
        setUbicacionWarning('⚠ Ubicación no registrada o desactivada');
      } else {
        setUbicacionWarning(null);
      }
    } catch (_) {
      console.error('Ubicacion validation error:', _);
    }
  };

  // Validate ubicacion exists on blur
  const handleUbicacionBlur = async () => {
    await validateUbicacionValue(form.ubicacion);
  };

  const scanUbicacion = () => {
    startScan({
      onScan: (raw) => {
        const val = String(raw || '').trim().toUpperCase().slice(0, 12);
        if (!val) return;
        setForm((prev) => ({ ...prev, ubicacion: val }));
        validateUbicacionValue(val);
        toast.success(`Ubicación escaneada: ${val}`);
        setTimeout(() => codigoInputRef.current?.focus(), 120);
      },
      onError: (msg) => {
        if (String(msg || '').includes('no disponible')) {
          ubicacionInputRef.current?.focus();
          toast.info('Escáner de cámara solo en APK móvil. Usa lector USB o escribe la ubicación.');
        } else {
          toast.error(msg || 'No se pudo abrir el escáner');
        }
      }
    });
  };

  const scanCodigo = () => {
    startScan({
      onScan: (raw) => {
        const val = String(raw || '').trim().toUpperCase().slice(0, 20);
        if (!val) return;
        setForm((prev) => ({ ...prev, codigo: val }));
        toast.success(`SKU escaneado: ${val}`);
      },
      onError: (msg) => {
        if (String(msg || '').includes('no disponible')) {
          codigoInputRef.current?.focus();
          toast.info('Escáner de cámara solo en APK móvil. Usa lector USB o escribe el código.');
        } else {
          toast.error(msg || 'No se pudo abrir el escáner');
        }
      }
    });
  };

  const handleInputChange = (e) => {
    const { name, value } = e.target;
    let finalValue = value;

    if (name === 'ubicacion') {
      finalValue = value.toUpperCase().slice(0, 12);
    } else if (name === 'codigo') {
      finalValue = value.toUpperCase().slice(0, 20);
    }

    setForm((prev) => ({ ...prev, [name]: finalValue }));
  };

  const addToQueue = (e) => {
    e.preventDefault();
    if (!form.ubicacion || !form.codigo) {
      setError('Faltan campos obligatorios (Ubicación y Código)');
      gsap.to(formRef.current, { x: [-10, 10, -10, 10, 0], duration: 0.4 });
      return;
    }

    const newItem = {
      id: globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random()}`,
      ...form,
      timestamp: new Date().toISOString()
    };

    setQueue([newItem, ...queue]);

    gsap.fromTo('.add-btn', { scale: 0.95 }, { scale: 1, duration: 0.2, ease: 'power2.out' });

    setForm((prev) => ({
      ...prev,
      codigo: '',
      serie: '',
      partida: '',
      pieza: '',
      fecha_vencimiento: '',
      talla: '',
      color: '',
      descripcion: ''
    }));
    setError(null);
    setUbicacionWarning(null);

    if (codigoInputRef.current) codigoInputRef.current.focus();
  };

  const removeFromQueue = (id, index) => {
    const el = queueItemsRef.current[index];
    gsap.to(el, {
      x: 50,
      opacity: 0,
      duration: 0.3,
      onComplete: () => {
        setQueue(queue.filter((item) => item.id !== id));
        gsap.set(el, { x: 0, opacity: 1 });
      }
    });
  };

  const clearQueue = () => {
    if (window.confirm('¿Limpiar toda la cola?')) {
      gsap.to(queueItemsRef.current, {
        y: 20,
        opacity: 0,
        stagger: 0.05,
        duration: 0.3,
        onComplete: () => setQueue([])
      });
    }
  };

  const buildVisualLocationRows = (items) =>
    items.map((item) => ({
      ubicacion: item.ubicacion,
      codigo: item.codigo,
      descripcion: item.descripcion || null,
      serie: item.serie || null,
      partida: item.partida || null,
      pieza: item.pieza || null,
      fecha_vencimiento: item.fecha_vencimiento || null,
      talla: item.talla || null,
      color: item.color || null,
      creado_por: user?.id || null,
      creado_por_nombre: user?.nombre || user?.email || null
    }));

  const syncMutation = useMutation({
    mutationFn: async () => {
      const rowsToInsert = buildVisualLocationRows(queue);

      const { data: saved, error } = await supabase.rpc('registrar_putaway_ubicaciones', {
        p_items: rowsToInsert
      });

      if (error) throw error;
      if (!saved || Number(saved.guardados) !== rowsToInsert.length) {
        throw new Error('Supabase no confirmó todos los registros de Put Away');
      }

      if (user) {
        try {
          await supabase.from('tms_historial_cargas').insert([
            {
              usuario_id: user.id,
              usuario_nombre: user.nombre || user.email || 'Usuario Desconocido',
              modulo: 'Put Away visual',
              tabla_destino: 'wms_ubicaciones',
              registros_totales: queue.length,
              registros_nuevos: queue.length,
              registros_actualizados: 0,
              registros_error: 0
            }
          ]);
        } catch (_) {
          console.error('Entry operation error:', _);
        }
      }
      return { saved: rowsToInsert.length };
    },
    onSuccess: ({ saved }) => {
      toast.success(
        `✅ ${saved} ubicación(es) guardadas y verificadas. Ya están disponibles en Ubicaciones.`
      );
      gsap.to(listRef.current, { y: 10, duration: 0.1, yoyo: true, repeat: 1 });
      setQueue([]);
      queryClient.invalidateQueries({ queryKey: ['putaway_visual'] });
      queryClient.invalidateQueries({ queryKey: ['warehouse-data'] });
    },
    onError: async (err) => {
      // Si estamos offline o es error de red, encolar en Dexie para sync automático
      const isOfflineError =
        !navigator.onLine ||
        err.message?.includes('Failed to fetch') ||
        err.message?.includes('NetworkError') ||
        err.message?.includes('ERR_INTERNET_DISCONNECTED') ||
        err.code === 'PGRST301';

      if (isOfflineError) {
        try {
          const rowsToInsert = buildVisualLocationRows(queue);

          const enqueued = await enqueueSyncItem({
            type: 'rpc',
            tableName: 'registrar_putaway_ubicaciones',
            recordId: `putaway_batch_${Date.now()}`,
            data: { p_items: rowsToInsert }
          });

          if (enqueued) {
            toast.info(
              `📦 ${queue.length} registros guardados offline. Se sincronizarán al recuperar conexión.`,
              {
                duration: 6000
              }
            );
            setQueue([]);
          } else {
            toast.error('Cola offline llena. No se pudieron guardar los datos.');
          }
        } catch (offlineErr) {
          console.error('[Entry] Error al encolar offline:', offlineErr);
          toast.error('Error al guardar offline: ' + offlineErr.message);
        }
      } else {
        toast.error('Error al guardar: ' + err.message);
      }
    }
  });

  const handleSync = async () => {
    setConfirmingSave(false);
    if (queue.length === 0) return;

    // Si estamos offline, encolar directamente sin intentar Supabase
    if (!navigator.onLine) {
      try {
        const rowsToInsert = buildVisualLocationRows(queue);

        const enqueued = await enqueueSyncItem({
          type: 'rpc',
          tableName: 'registrar_putaway_ubicaciones',
          recordId: `putaway_batch_${Date.now()}`,
          data: { p_items: rowsToInsert }
        });

        if (enqueued) {
          toast.info(
            `📦 ${queue.length} registros guardados offline. Se sincronizarán automáticamente.`,
            {
              duration: 6000
            }
          );
          setQueue([]);
        } else {
          toast.error('Cola offline llena. Conecta a internet para sincronizar.');
        }
      } catch (err) {
        console.error('[Entry] Error al encolar offline:', err);
        toast.error('Error al guardar offline: ' + err.message);
      }
      return;
    }

    syncMutation.mutate();
  };

  const requiredReady = Boolean(form.ubicacion && form.codigo);

  return (
    <div
      ref={containerRef}
      className="min-h-screen bg-slate-50 px-3 pb-24 pt-3 text-slate-700 sm:px-6 sm:pt-5"
    >
      <div className="mx-auto max-w-[1600px] space-y-4">
        {/* ── CABECERA PREMIUM COMPACTA (en móvil deja el formulario visible de inmediato) ── */}
        <section className="q-hero-premium relative overflow-hidden rounded-[1.75rem] bg-gradient-to-br from-slate-950 via-slate-900 to-orange-950 text-white p-4 sm:p-6 shadow-xl shadow-slate-950/15">
          <div className="relative z-10 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="flex h-12 w-12 sm:h-14 sm:w-14 shrink-0 items-center justify-center rounded-2xl bg-orange-500/20 border border-orange-400/30 text-orange-300 shadow-inner">
                <PackagePlus size={24} strokeWidth={2.2} />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5 mb-1">
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-orange-400/30 bg-orange-500/15 px-2.5 py-0.5 text-[10px] font-black uppercase tracking-[0.18em] text-orange-300">
                    Inbound · Put Away
                  </span>
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[10px] font-black ${
                      isOnline
                        ? 'border-emerald-400/30 bg-emerald-500/15 text-emerald-300'
                        : 'border-rose-400/30 bg-rose-500/20 text-rose-200'
                    }`}
                  >
                    {isOnline ? <Wifi size={11} /> : <WifiOff size={11} />}
                    {isOnline ? 'En línea' : 'Offline'}
                  </span>
                </div>
                <h1 className="text-xl sm:text-3xl font-black tracking-tight truncate">
                  Ingreso de{' '}
                  <span className="text-transparent bg-clip-text bg-gradient-to-r from-orange-400 to-amber-300">
                    Mercancía
                  </span>
                </h1>
                <p className="hidden sm:block text-xs text-slate-300 mt-0.5">
                  Escanea ubicación y SKU para registrar referencias visuales sin alterar stock.
                </p>
              </div>
            </div>

            {/* Acciones rápidas de escaneo + estado de cola */}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={scanUbicacion}
                disabled={isScanning}
                className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 px-3.5 py-2.5 text-xs font-black text-white transition-all active:scale-95 disabled:opacity-50"
              >
                <Camera size={15} className="text-orange-300" />
                <span>Ubicación</span>
              </button>
              <button
                type="button"
                onClick={scanCodigo}
                disabled={isScanning}
                className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 rounded-xl bg-orange-500 hover:bg-orange-400 px-3.5 py-2.5 text-xs font-black text-white shadow-lg shadow-orange-950/30 transition-all active:scale-95 disabled:opacity-50"
              >
                <ScanLine size={15} />
                <span>Escanear SKU</span>
              </button>
              <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs font-bold">
                <span className="text-slate-400 text-[10px] uppercase tracking-wider">Cola</span>
                <span className="rounded-lg bg-orange-500/25 border border-orange-400/30 px-2 py-0.5 text-sm font-black text-orange-200 tabular-nums">
                  {queue.length}
                </span>
              </div>
            </div>
          </div>
        </section>

        {/* ── ÁREA OPERATIVA: CAPTURA + COLA ── */}
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-[440px_minmax(0,1fr)] xl:gap-5">
          {/* PASO 1: CAPTURA CON ESCÁNER */}
          <div className="space-y-4">
            <div className="rounded-3xl border border-slate-200/90 bg-white p-4 sm:p-6 shadow-sm">
              <div className="mb-4 flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
                <div className="flex items-center gap-2.5">
                  <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-slate-900 text-xs font-black text-white">
                    1
                  </span>
                  <div>
                    <h2 className="text-sm sm:text-base font-black text-slate-900 leading-tight">
                      Captura Put Away
                    </h2>
                    <p className="text-[11px] text-slate-400">
                      Referencia visual · no modifica stock
                    </p>
                  </div>
                </div>
                <span
                  className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[10px] font-black ${
                    requiredReady
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                      : 'border-amber-200 bg-amber-50 text-amber-700'
                  }`}
                >
                  {requiredReady ? (
                    <>
                      <CheckCircle2 size={12} /> Listo
                    </>
                  ) : (
                    <>
                      <AlertCircle size={12} /> Pendiente
                    </>
                  )}
                </span>
              </div>

              <form ref={formRef} onSubmit={addToQueue} className="space-y-4">
                {/* UBICACION + ESCÁNER */}
                <div>
                  <label className="flex items-center justify-between text-[11px] font-black text-slate-500 uppercase mb-1.5 tracking-wider">
                    <span className="inline-flex items-center gap-1">
                      <MapPin size={12} className="text-orange-500" />
                      Ubicación <span className="text-rose-500">*</span>
                    </span>
                    <span className="text-[10px] font-semibold text-slate-400 normal-case">
                      RACK-POS-NIVEL
                    </span>
                  </label>
                  <div className="flex items-stretch gap-2">
                    <div className="relative flex-1">
                      <input
                        ref={ubicacionInputRef}
                        type="text"
                        name="ubicacion"
                        className="w-full rounded-2xl border border-slate-200 bg-slate-50/80 px-4 py-3.5 pr-10 font-mono text-base sm:text-lg font-black uppercase text-slate-900 outline-none transition-all placeholder:text-slate-400 focus:border-orange-400 focus:bg-white focus:ring-2 focus:ring-orange-100"
                        placeholder="AA-01-01A"
                        value={form.ubicacion}
                        onChange={handleInputChange}
                        onBlur={handleUbicacionBlur}
                        maxLength={12}
                        required
                        autoFocus
                      />
                      <QrCode
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
                        size={18}
                      />
                    </div>
                    <button
                      type="button"
                      onClick={scanUbicacion}
                      disabled={isScanning}
                      title="Escanear código de ubicación con cámara"
                      aria-label="Escanear ubicación"
                      className="inline-flex items-center justify-center gap-1.5 rounded-2xl bg-slate-900 hover:bg-slate-800 px-4 text-xs font-black text-white shadow-sm transition-all active:scale-95 disabled:opacity-50 shrink-0"
                    >
                      <Camera size={18} className="text-orange-400" />
                      <span className="hidden sm:inline">Scan</span>
                    </button>
                  </div>
                  {ubicacionWarning && (
                    <div className="mt-1.5 p-2.5 bg-amber-50 border border-amber-200 rounded-xl flex items-center gap-2 text-xs text-amber-800 font-semibold">
                      <AlertTriangle size={14} className="text-amber-500 shrink-0" />
                      {ubicacionWarning}
                    </div>
                  )}
                </div>

                {/* CODIGO / SKU + ESCÁNER */}
                <div>
                  <label className="flex items-center justify-between text-[11px] font-black text-slate-500 uppercase mb-1.5 tracking-wider">
                    <span className="inline-flex items-center gap-1">
                      <Barcode size={13} className="text-orange-500" />
                      Código / SKU <span className="text-rose-500">*</span>
                    </span>
                    <span className="text-[10px] font-semibold text-slate-400 normal-case">
                      Máx. 20 caracteres
                    </span>
                  </label>
                  <div className="flex items-stretch gap-2">
                    <div className="relative flex-1">
                      <input
                        ref={codigoInputRef}
                        type="text"
                        name="codigo"
                        className="w-full rounded-2xl border border-slate-200 bg-slate-50/80 px-4 py-3.5 pr-10 font-mono text-base sm:text-lg font-black uppercase text-slate-900 outline-none transition-all placeholder:text-slate-400 focus:border-orange-400 focus:bg-white focus:ring-2 focus:ring-orange-100"
                        placeholder="Escanea o escribe SKU…"
                        value={form.codigo}
                        onChange={handleInputChange}
                        maxLength={20}
                        required
                      />
                      {loadingDesc ? (
                        <Loader2
                          className="animate-spin absolute right-3 top-1/2 -translate-y-1/2 text-orange-500"
                          size={18}
                        />
                      ) : (
                        <ScanLine
                          className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
                          size={18}
                        />
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={scanCodigo}
                      disabled={isScanning}
                      title="Escanear código de barras o QR del producto"
                      aria-label="Escanear SKU"
                      className="inline-flex items-center justify-center gap-1.5 rounded-2xl bg-orange-500 hover:bg-orange-600 px-4 text-xs font-black text-white shadow-sm transition-all active:scale-95 disabled:opacity-50 shrink-0"
                    >
                      <Camera size={18} />
                      <span className="hidden sm:inline">Scan</span>
                    </button>
                  </div>
                </div>

                {/* DESCRIPCION (AUTO) */}
                <div>
                  <label className="block text-[11px] font-black text-slate-500 uppercase mb-1.5 tracking-wider">
                    Descripción (Automático)
                  </label>
                  <textarea
                    name="descripcion"
                    rows="2"
                    className={`desc-field w-full resize-none rounded-2xl border p-3 text-xs sm:text-sm font-bold transition-colors focus:outline-none ${
                      form.descripcion
                        ? 'border-emerald-200 bg-emerald-50/60 text-emerald-900'
                        : 'border-slate-200 bg-slate-50 text-slate-500'
                    }`}
                    placeholder="Se completará automáticamente al escanear o escribir el SKU…"
                    value={form.descripcion}
                    readOnly
                    tabIndex="-1"
                  />
                </div>

                {error && (
                  <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl flex items-center gap-2 text-xs sm:text-sm font-bold text-rose-700">
                    <AlertCircle size={16} className="shrink-0" />
                    {error}
                  </div>
                )}

                <button
                  type="submit"
                  className="add-btn flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-slate-900 via-slate-800 to-orange-600 hover:brightness-110 px-4 py-3.5 text-sm sm:text-base font-black text-white shadow-lg shadow-slate-900/15 transition-all active:scale-[0.98]"
                >
                  <PackagePlus size={20} />
                  <span>AGREGAR A COLA</span>
                </button>
              </form>
            </div>
          </div>

          {/* PASO 2: COLA DE PROCESAMIENTO */}
          <div className="min-w-0">
            <div
              ref={listRef}
              className="flex min-h-[420px] sm:h-[680px] flex-col overflow-hidden rounded-3xl border border-slate-200/90 bg-white shadow-sm"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 bg-white px-4 sm:px-6 py-4">
                <div className="flex items-center gap-2.5">
                  <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-orange-100 text-xs font-black text-orange-700">
                    2
                  </span>
                  <div>
                    <h2 className="text-sm sm:text-base font-black text-slate-900 leading-tight">
                      Cola de procesamiento
                    </h2>
                    <p className="text-[11px] text-slate-400">
                      {queue.length} registro(s) listos para guardar
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={clearQueue}
                  disabled={queue.length === 0}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] font-black text-rose-700 transition-colors hover:bg-rose-100 disabled:opacity-40"
                >
                  <Trash2 size={13} />
                  Vaciar cola
                </button>
              </div>

              <div className="flex-1 overflow-y-auto bg-slate-50/60 p-3.5 sm:p-5">
                {queue.length === 0 ? (
                  <div className="flex h-full min-h-[260px] flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white/80 px-6 text-center">
                    <div className="mb-3 flex h-16 w-16 items-center justify-center rounded-2xl bg-slate-100 text-slate-300">
                      <Box size={32} />
                    </div>
                    <p className="text-base font-black text-slate-800">La cola está vacía</p>
                    <p className="mt-1 max-w-sm text-xs text-slate-500">
                      Escanea una ubicación y un SKU para ir acumulando tus asignaciones visuales.
                    </p>
                  </div>
                ) : (
                  (() => {
                    queueItemsRef.current = [];
                    return null;
                  })() || (
                    <div className="space-y-2.5 q-stagger">
                      {queue.map((item, index) => (
                        <div
                          key={item.id}
                          ref={(el) => {
                            if (el) queueItemsRef.current[index] = el;
                          }}
                          className="q-card-premium group rounded-2xl border border-slate-200/90 bg-white p-3.5 sm:p-4 shadow-sm"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="flex min-w-0 flex-1 items-start gap-3">
                              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-slate-900 to-orange-600 text-xs font-black text-white shadow-sm">
                                {queue.length - index}
                              </div>

                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="inline-flex items-center gap-1 rounded-lg bg-sky-50 border border-sky-200 px-2 py-0.5 font-mono text-xs font-black text-sky-800">
                                    <MapPin size={11} /> {item.ubicacion}
                                  </span>
                                  <span className="font-mono text-sm font-black text-orange-600">
                                    {item.codigo}
                                  </span>
                                  <span className="text-[11px] font-semibold text-slate-400 tabular-nums ml-auto">
                                    {new Date(item.timestamp).toLocaleTimeString('es-CL', {
                                      hour: '2-digit',
                                      minute: '2-digit'
                                    })}
                                  </span>
                                </div>

                                {item.descripcion && (
                                  <p className="mt-1 text-xs font-medium text-slate-600 line-clamp-1">
                                    {item.descripcion}
                                  </p>
                                )}

                                {(item.serie ||
                                  item.partida ||
                                  item.pieza ||
                                  item.fecha_vencimiento ||
                                  item.talla ||
                                  item.color) && (
                                  <div className="mt-2 flex flex-wrap gap-1.5">
                                    {item.serie && (
                                      <span className="rounded-md border border-sky-200 bg-sky-50 px-2 py-0.5 text-[10px] font-bold text-sky-700">
                                        Serie: {item.serie}
                                      </span>
                                    )}
                                    {item.partida && (
                                      <span className="rounded-md border border-violet-200 bg-violet-50 px-2 py-0.5 text-[10px] font-bold text-violet-700">
                                        Partida: {item.partida}
                                      </span>
                                    )}
                                    {item.pieza && (
                                      <span className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-bold text-slate-600">
                                        Pieza: {item.pieza}
                                      </span>
                                    )}
                                    {item.fecha_vencimiento && (
                                      <span className="rounded-md border border-orange-200 bg-orange-50 px-2 py-0.5 text-[10px] font-bold text-orange-700">
                                        Vence: {item.fecha_vencimiento}
                                      </span>
                                    )}
                                    {item.talla && (
                                      <span className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-bold text-slate-600">
                                        Talla: {item.talla}
                                      </span>
                                    )}
                                    {item.color && (
                                      <span className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-bold text-slate-600">
                                        Color: {item.color}
                                      </span>
                                    )}
                                  </div>
                                )}
                              </div>
                            </div>

                            <button
                              type="button"
                              onClick={() => removeFromQueue(item.id, index)}
                              title="Quitar de la cola"
                              className="inline-flex items-center justify-center rounded-xl border border-slate-200 bg-slate-50 p-2 text-slate-400 transition-colors hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600 shrink-0"
                            >
                              <Trash2 size={15} />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )
                )}
              </div>

              <div className="border-t border-slate-100 bg-white p-4 sm:p-5">
                <button
                  type="button"
                  onClick={() => setConfirmingSave(true)}
                  disabled={queue.length === 0 || syncMutation.isPending}
                  className="flex w-full items-center justify-center gap-2.5 rounded-2xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:brightness-110 px-4 py-3.5 text-sm sm:text-base font-black text-white shadow-lg shadow-emerald-900/15 transition-all active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45"
                >
                  {syncMutation.isPending ? (
                    <>
                      <Loader2 size={20} className="animate-spin" /> GUARDANDO...
                    </>
                  ) : (
                    <>
                      <Save size={20} /> GUARDAR UBICACIONES ({queue.length})
                    </>
                  )}
                </button>
                <p className="mt-2 text-center text-[11px] text-slate-400">
                  {isOnline
                    ? 'Guarda la referencia visual en Supabase sin modificar stock.'
                    : 'Sin conexión: se guardará en cola offline para sincronizar luego.'}
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>

      {confirmingSave && (
        <ConfirmarUbicaciones
          count={queue.length}
          onCancel={() => setConfirmingSave(false)}
          onConfirm={handleSync}
        />
      )}
    </div>
  );
};

export default Entry;
