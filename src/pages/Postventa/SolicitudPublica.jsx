import { useState, useRef, useMemo, useEffect, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import { supabase } from '../../supabase';
import {
  CheckCircle2,
  Send,
  LifeBuoy,
  AlertCircle,
  Search,
  Calendar,
  Clock,
  Wrench,
  MapPin,
  Copy,
  Check,
  Loader2,
  FileSearch,
  PlusCircle,
  RefreshCw
} from 'lucide-react';
import {
  PV_TIPOS_SOLICITUD,
  PV_PRIORIDADES,
  PV_REGIONES,
  PV_COTIZAR
} from '../../services/postventaService';
import { comunasDeRegion } from '../../constants/comunasChile';

// ============================================================================
// Formulario PÚBLICO de solicitud y seguimiento de servicio (sin login).
// Ruta abierta /soporte (soporta ?folio=TKT-2026-931 para seguimiento directo).
// ============================================================================
const FORM_INICIAL = {
  cliente: '',
  contacto: '',
  equipo_modelo: '',
  numero_serie: '',
  tipo_solicitud: '',
  prioridad: 'Media',
  region: '',
  comuna: '',
  cotizar: 'No',
  descripcion: '',
  observaciones: '',
  website: '' // honeypot
};

function Campo({ label, req, children, hint }) {
  return (
    <div>
      <label className="text-[11px] font-bold text-slate-500 uppercase tracking-wide">
        {label}
        {req && <span className="text-orange-500"> *</span>}
      </label>
      {children}
      {hint && <p className="text-[11px] text-slate-400 mt-0.5">{hint}</p>}
    </div>
  );
}

const inputCls =
  'w-full px-3 py-2 rounded-xl border border-slate-200 text-sm bg-white focus:border-orange-400 focus:ring-2 focus:ring-orange-100 outline-none transition';

function estadoBadgeCls(estado) {
  const e = String(estado || '').toLowerCase();
  if (e === 'cerrado' || e === 'resuelto')
    return 'bg-emerald-50 text-emerald-700 border-emerald-200';
  if (e === 'cancelado') return 'bg-rose-50 text-rose-700 border-rose-200';
  if (e.includes('agend') || e.includes('proceso') || e.includes('ruta') || e.includes('atenc'))
    return 'bg-sky-50 text-sky-700 border-sky-200';
  if (e.includes('repuesto') || e.includes('cotiz') || e.includes('espera'))
    return 'bg-amber-50 text-amber-700 border-amber-200';
  return 'bg-orange-50 text-orange-700 border-orange-200';
}

function pasoActual(ticket) {
  const e = String(ticket?.estado || '').toLowerCase();
  if (e === 'cerrado' || e === 'resuelto') return 4;
  if (ticket?.fecha_programada || e.includes('agend') || e.includes('ruta')) return 3;
  if (ticket?.tecnico_asignado || (e !== 'abierto' && e !== 'nuevo' && e !== '')) return 2;
  return 1;
}

function fmtFecha(v) {
  if (!v) return '—';
  const m = String(v).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) return `${m[3]}/${m[2]}/${m[1]}`;
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return String(v);
  return d.toLocaleDateString('es-CL', { day: '2-digit', month: 'short', year: 'numeric' });
}

function fmtFechaHora(v) {
  if (!v) return '—';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return String(v);
  return d.toLocaleString('es-CL', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
}

function trackingUrlFor(folio) {
  if (typeof window === 'undefined' || !folio) return '';
  return `${window.location.origin}/soporte?folio=${encodeURIComponent(folio)}`;
}

// ── Vista de Seguimiento Público de Ticket ──────────────────────────────────
function SeguimientoTicket({ folioInicial, onVolverSolicitud }) {
  const [folioInput, setFolioInput] = useState(folioInicial || '');
  const [buscando, setBuscando] = useState(false);
  const [err, setErr] = useState('');
  const [ticket, setTicket] = useState(null);
  const [copiado, setCopiado] = useState(false);

  const consultar = useCallback(async (codigo) => {
    const q = String(codigo ?? '').trim();
    if (!q) {
      setErr('Ingresa el número de folio de tu ticket (ej. TKT-2026-931).');
      return;
    }
    setBuscando(true);
    setErr('');
    try {
      const { data, error } = await supabase.rpc('consultar_pv_ticket_publico', { p_folio: q });
      if (error) throw new Error(error.message || 'No se pudo consultar el ticket.');
      if (!data?.found || !data?.ticket) {
        setTicket(null);
        setErr(
          data?.error ||
            'No encontramos un ticket con ese número de folio. Verifica el código e intenta nuevamente.'
        );
      } else {
        setTicket(data.ticket);
      }
    } catch (e) {
      setTicket(null);
      setErr(e.message || 'No se pudo consultar el estado del ticket.');
    } finally {
      setBuscando(false);
    }
  }, []);

  useEffect(() => {
    if (folioInicial) {
      setFolioInput(folioInicial);
      consultar(folioInicial);
    }
  }, [folioInicial, consultar]);

  const copiarLink = async () => {
    if (!ticket?.numero) return;
    try {
      await navigator.clipboard.writeText(trackingUrlFor(ticket.numero));
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2200);
    } catch {
      // ignore clipboard errors
    }
  };

  const step = ticket ? pasoActual(ticket) : 0;
  const pasos = [
    { n: 1, label: 'Recibido' },
    { n: 2, label: 'En revisión' },
    { n: 3, label: 'Visita / Atención' },
    { n: 4, label: 'Finalizado' }
  ];

  return (
    <div className="space-y-4">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          consultar(folioInput);
        }}
        className="bg-white rounded-2xl shadow-xl border border-slate-100 p-5 sm:p-6 space-y-4"
      >
        <div>
          <h2 className="text-base sm:text-lg font-black text-slate-900">
            Seguimiento de tu solicitud
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            Ingresa el número de folio que recibiste al registrar tu solicitud (ej.{' '}
            <span className="font-mono font-bold text-slate-700">TKT-2026-931</span>).
          </p>
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search
              size={16}
              className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
            />
            <input
              value={folioInput}
              onChange={(e) => setFolioInput(e.target.value.toUpperCase())}
              placeholder="Ej. TKT-2026-931"
              maxLength={40}
              className="w-full pl-10 pr-3 py-2.5 rounded-xl border border-slate-200 text-sm font-mono font-bold text-slate-900 bg-slate-50/70 focus:bg-white focus:border-orange-400 focus:ring-2 focus:ring-orange-100 outline-none transition"
            />
          </div>
          <button
            type="submit"
            disabled={buscando}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-orange-500 hover:bg-orange-600 disabled:opacity-50 text-white font-black text-sm shadow-sm transition shrink-0"
          >
            {buscando ? <Loader2 size={16} className="animate-spin" /> : <FileSearch size={16} />}
            {buscando ? 'Consultando…' : 'Consultar estado'}
          </button>
        </div>

        {err && (
          <div className="flex items-start gap-2 bg-rose-50 border border-rose-200 rounded-xl px-4 py-3 text-sm text-rose-700">
            <AlertCircle size={18} className="shrink-0 mt-0.5" />
            <span>{err}</span>
          </div>
        )}
      </form>

      {ticket && (
        <div className="bg-white rounded-2xl shadow-xl border border-slate-100 overflow-hidden">
          {/* Cabecera del Ticket */}
          <div className="px-5 sm:px-6 py-4 bg-gradient-to-r from-slate-950 via-slate-900 to-orange-950 text-white flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-[10px] font-black uppercase tracking-[0.2em] text-orange-300">
                Folio de seguimiento
              </p>
              <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                <h3 className="text-xl sm:text-2xl font-black tracking-tight font-mono">
                  {ticket.numero}
                </h3>
                {ticket.folio_tipo && (
                  <span className="rounded-lg bg-white/10 border border-white/15 px-2 py-0.5 text-[11px] font-mono font-bold text-slate-200">
                    {ticket.folio_tipo}
                  </span>
                )}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <span
                className={`rounded-full border px-3 py-1 text-xs font-black uppercase tracking-wider ${estadoBadgeCls(ticket.estado)}`}
              >
                {ticket.estado || 'Abierto'}
              </span>
              <button
                type="button"
                onClick={() => consultar(ticket.numero)}
                disabled={buscando}
                title="Actualizar estado"
                className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white transition"
              >
                <RefreshCw size={15} className={buscando ? 'animate-spin' : ''} />
              </button>
            </div>
          </div>

          <div className="p-5 sm:p-6 space-y-5">
            {/* Barra de progreso de 4 etapas */}
            <div>
              <div className="grid grid-cols-4 gap-2">
                {pasos.map((p) => {
                  const done = step >= p.n;
                  const current = step === p.n;
                  return (
                    <div key={p.n} className="text-center">
                      <div
                        className={`h-2 rounded-full transition-all ${
                          done ? 'bg-orange-500' : 'bg-slate-200'
                        }`}
                      />
                      <div
                        className={`mt-2 text-[11px] font-bold leading-tight ${
                          current
                            ? 'text-orange-600 font-black'
                            : done
                              ? 'text-slate-800'
                              : 'text-slate-400'
                        }`}
                      >
                        {p.label}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Visita Programada (si existe) */}
            {ticket.fecha_programada && (
              <div className="rounded-2xl border border-sky-200 bg-sky-50/70 p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-sky-100 text-sky-700 flex items-center justify-center shrink-0">
                    <Calendar size={19} />
                  </div>
                  <div>
                    <p className="text-[10px] font-black uppercase tracking-wider text-sky-700">
                      Visita técnica programada
                    </p>
                    <p className="text-sm font-black text-slate-900">
                      {fmtFecha(ticket.fecha_programada)}
                      {ticket.hora_programada
                        ? ` · ${String(ticket.hora_programada).slice(0, 5)} hrs`
                        : ''}
                    </p>
                  </div>
                </div>
                {ticket.tecnico_asignado && (
                  <div className="inline-flex items-center gap-1.5 rounded-xl bg-white border border-sky-200 px-3 py-1.5 text-xs font-bold text-slate-700">
                    <Wrench size={13} className="text-sky-600" />
                    Técnico: {ticket.tecnico_asignado}
                  </div>
                )}
              </div>
            )}

            {/* Datos del equipo y solicitud */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3">
                <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 block">
                  Equipo / Modelo
                </span>
                <span className="font-bold text-slate-900 text-sm mt-0.5 block">
                  {ticket.equipo_modelo || '—'}
                </span>
                {ticket.numero_serie && (
                  <span className="text-[11px] font-mono text-slate-500">
                    Serie: {ticket.numero_serie}
                  </span>
                )}
              </div>
              <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3">
                <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 block">
                  Tipo y Ubicación
                </span>
                <span className="font-bold text-slate-900 text-sm mt-0.5 block">
                  {ticket.tipo_solicitud || 'Servicio Técnico'}
                </span>
                <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">
                  <MapPin size={11} />
                  {[ticket.comuna, ticket.region].filter(Boolean).join(', ') || 'Por definir'}
                </span>
              </div>
              <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3">
                <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 block">
                  Fecha de ingreso
                </span>
                <span className="font-bold text-slate-800 mt-0.5 block">
                  {fmtFecha(ticket.fecha_apertura || ticket.created_at)}
                </span>
              </div>
              <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3">
                <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 block">
                  Técnico asignado
                </span>
                <span className="font-bold text-slate-800 mt-0.5 block">
                  {ticket.tecnico_asignado || 'Por asignar'}
                </span>
              </div>
            </div>

            {ticket.resultado && (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 text-xs">
                <span className="text-[10px] font-black uppercase tracking-wider text-emerald-700 block">
                  Resultado / Cierre
                </span>
                <p className="font-semibold text-emerald-900 mt-1">{ticket.resultado}</p>
              </div>
            )}

            {/* Historial de estados */}
            {Array.isArray(ticket.historial) && ticket.historial.length > 0 && (
              <div className="pt-2 border-t border-slate-100">
                <h4 className="text-[11px] font-black uppercase tracking-wider text-slate-500 mb-3 flex items-center gap-1.5">
                  <Clock size={13} /> Historial de actualizaciones
                </h4>
                <ol className="relative border-l-2 border-slate-200 ml-2 space-y-3 pl-4">
                  {ticket.historial.map((h, i) => (
                    <li key={i} className="relative">
                      <span
                        className={`absolute -left-[21px] top-1 w-2.5 h-2.5 rounded-full ring-4 ring-white ${
                          i === 0 ? 'bg-orange-500' : 'bg-slate-300'
                        }`}
                      />
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-black text-slate-800">
                          {h.estado_nuevo || 'Actualización'}
                        </span>
                        <span className="text-[11px] text-slate-400 tabular-nums">
                          {fmtFechaHora(h.created_at)}
                        </span>
                      </div>
                      {h.resultado && (
                        <p className="text-xs text-slate-500 mt-0.5">{h.resultado}</p>
                      )}
                    </li>
                  ))}
                </ol>
              </div>
            )}

            {/* Acciones inferiores */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={copiarLink}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-bold text-slate-700 transition"
              >
                {copiado ? <Check size={14} className="text-emerald-600" /> : <Copy size={14} />}
                {copiado ? 'Enlace copiado' : 'Copiar link de seguimiento'}
              </button>
              <button
                type="button"
                onClick={onVolverSolicitud}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold text-orange-600 hover:bg-orange-50 transition"
              >
                <PlusCircle size={14} /> Crear nueva solicitud
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function SolicitudPublica() {
  const [searchParams, setSearchParams] = useSearchParams();
  const folioParam = searchParams.get('folio') || '';
  const [modo, setModo] = useState(folioParam ? 'seguimiento' : 'solicitud'); // 'solicitud' | 'seguimiento'
  const [folioSeguimiento, setFolioSeguimiento] = useState(folioParam);
  const [form, setForm] = useState(FORM_INICIAL);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState('');
  const [ok, setOk] = useState(null); // { numero }
  const [linkCopiado, setLinkCopiado] = useState(false);
  const cargadoEn = useRef(Date.now());

  useEffect(() => {
    if (folioParam) {
      setFolioSeguimiento(folioParam);
      setModo('seguimiento');
    }
  }, [folioParam]);

  const abrirSeguimiento = (folio = '') => {
    setOk(null);
    setFolioSeguimiento(folio);
    setModo('seguimiento');
    if (folio) setSearchParams({ folio }, { replace: true });
    else setSearchParams({}, { replace: true });
  };

  const abrirSolicitud = () => {
    setOk(null);
    setModo('solicitud');
    setSearchParams({}, { replace: true });
    cargadoEn.current = Date.now();
  };

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e?.target ? e.target.value : e }));
  const setRegion = (e) => setForm((f) => ({ ...f, region: e.target.value, comuna: '' }));
  const comunas = useMemo(() => comunasDeRegion(form.region) || [], [form.region]);
  const puedeEnviar = useMemo(
    () =>
      ['cliente', 'contacto', 'equipo_modelo', 'descripcion'].every((k) => String(form[k]).trim()),
    [form]
  );

  const enviar = async (e) => {
    e?.preventDefault?.();
    if (!puedeEnviar || enviando) return;
    setEnviando(true);
    setError('');
    try {
      const payload = { ...form, t_ms: Date.now() - cargadoEn.current };
      const { data, error: fnErr } = await supabase.functions.invoke('postventa-publico', {
        body: payload
      });
      const body = data || (fnErr?.context ? await fnErr.context.json().catch(() => null) : null);
      if (fnErr && !body?.ok)
        throw new Error(body?.error || fnErr.message || 'No se pudo enviar la solicitud.');
      if (!body?.ok) throw new Error(body?.error || 'No se pudo enviar la solicitud.');
      setOk({ numero: body.numero });
    } catch (err) {
      setError(err.message || 'No se pudo enviar la solicitud. Intenta nuevamente.');
    } finally {
      setEnviando(false);
    }
  };

  if (ok) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="w-full max-w-md bg-white rounded-2xl shadow-xl border border-slate-100 p-8 text-center">
          <div className="w-16 h-16 rounded-full bg-emerald-50 flex items-center justify-center mx-auto mb-4">
            <CheckCircle2 className="text-emerald-500" size={40} />
          </div>
          <h1 className="text-xl font-black text-slate-900 mb-1">¡Solicitud recibida!</h1>
          <p className="text-sm text-slate-500 mb-4">
            Hemos registrado tu solicitud de servicio. Nuestro equipo técnico la revisará y se
            pondrá en contacto contigo.
          </p>
          {ok.numero && (
            <div className="bg-orange-50 border border-orange-200 rounded-xl px-4 py-3 mb-5">
              <p className="text-[11px] font-bold text-orange-600 uppercase tracking-wide">
                Número de folio
              </p>
              <p className="text-2xl font-black text-orange-600 tracking-tight font-mono">
                {ok.numero}
              </p>
              <p className="text-[11px] text-orange-500/80 mt-1">
                Guarda este número para dar seguimiento.
              </p>
            </div>
          )}

          <div className="space-y-2.5">
            {ok.numero && (
              <>
                <button
                  type="button"
                  onClick={() => abrirSeguimiento(ok.numero)}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-orange-500 hover:bg-orange-600 text-white font-black text-sm shadow-sm transition"
                >
                  <FileSearch size={17} /> Haga seguimiento de su ticket
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(trackingUrlFor(ok.numero));
                      setLinkCopiado(true);
                      setTimeout(() => setLinkCopiado(false), 2200);
                    } catch {
                      // ignore
                    }
                  }}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 font-bold text-xs transition"
                >
                  {linkCopiado ? (
                    <Check size={14} className="text-emerald-600" />
                  ) : (
                    <Copy size={14} />
                  )}
                  {linkCopiado ? 'Enlace de seguimiento copiado' : 'Copiar enlace de seguimiento'}
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => {
                setOk(null);
                setForm(FORM_INICIAL);
                cargadoEn.current = Date.now();
              }}
              className="w-full px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-sm transition"
            >
              Crear otra solicitud
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 py-8 px-4">
      <div className="w-full max-w-2xl mx-auto">
        {/* Cabecera de marca */}
        <div className="text-center mb-5">
          <img
            src="/logo-ptm.png"
            alt="PTM Health Care"
            className="h-14 mx-auto mb-3 object-contain"
          />
          <div className="inline-flex items-center gap-2 text-orange-600 font-black text-lg">
            <LifeBuoy size={20} /> Portal de Servicio Técnico
          </div>
          <p className="text-sm text-slate-500 mt-1 max-w-lg mx-auto">
            {modo === 'seguimiento'
              ? 'Consulta en línea el estado, técnico asignado y fecha de visita de tu ticket.'
              : 'Completa este formulario para solicitar servicio, mantención o reportar una falla. Recibirás un número de folio para dar seguimiento.'}
          </p>

          {/* Selector principal: Nueva solicitud / Haga seguimiento de su ticket */}
          <div className="mt-4 inline-flex items-center rounded-2xl bg-white border border-slate-200 p-1 shadow-sm">
            <button
              type="button"
              onClick={abrirSolicitud}
              className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-black transition-all ${
                modo === 'solicitud'
                  ? 'bg-slate-900 text-white shadow-sm'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <PlusCircle size={14} /> Nueva solicitud
            </button>
            <button
              type="button"
              onClick={() => abrirSeguimiento(folioSeguimiento)}
              className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-black transition-all ${
                modo === 'seguimiento'
                  ? 'bg-orange-500 text-white shadow-sm'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <FileSearch size={14} /> Haga seguimiento de su ticket
            </button>
          </div>
        </div>

        {modo === 'seguimiento' ? (
          <SeguimientoTicket
            folioInicial={folioSeguimiento}
            onVolverSolicitud={abrirSolicitud}
          />
        ) : (
          <form
            onSubmit={enviar}
            className="bg-white rounded-2xl shadow-xl border border-slate-100 p-6 space-y-4"
          >
            {/* Honeypot — oculto para humanos, tentador para bots */}
            <input
              type="text"
              name="website"
              tabIndex={-1}
              autoComplete="off"
              value={form.website}
              onChange={set('website')}
              className="hidden"
              aria-hidden="true"
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Campo label="Empresa / Cliente" req>
                <input
                  className={inputCls}
                  value={form.cliente}
                  onChange={set('cliente')}
                  placeholder="Nombre de la empresa o cliente"
                  maxLength={300}
                />
              </Campo>
              <Campo label="Contacto" req hint="Nombre, teléfono o correo para ubicarte.">
                <input
                  className={inputCls}
                  value={form.contacto}
                  onChange={set('contacto')}
                  placeholder="Nombre y teléfono / correo"
                  maxLength={300}
                />
              </Campo>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Campo
                label="Equipo / Modelo"
                req
                hint="Si no conoces el modelo exacto, describe el equipo."
              >
                <input
                  className={inputCls}
                  value={form.equipo_modelo}
                  onChange={set('equipo_modelo')}
                  placeholder="Ej: Monitor multiparámetro, Cardiomax…"
                  maxLength={300}
                />
              </Campo>
              <Campo label="N° de serie" hint="Opcional.">
                <input
                  className={inputCls}
                  value={form.numero_serie}
                  onChange={set('numero_serie')}
                  placeholder="Opcional"
                  maxLength={120}
                />
              </Campo>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <Campo label="Tipo de solicitud">
                <select
                  className={inputCls}
                  value={form.tipo_solicitud}
                  onChange={set('tipo_solicitud')}
                >
                  <option value="">Selecciona…</option>
                  {PV_TIPOS_SOLICITUD.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </Campo>
              <Campo label="Prioridad">
                <select className={inputCls} value={form.prioridad} onChange={set('prioridad')}>
                  {PV_PRIORIDADES.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </Campo>
              <Campo label="¿Cotizar?">
                <select className={inputCls} value={form.cotizar} onChange={set('cotizar')}>
                  {PV_COTIZAR.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </Campo>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Campo label="Región">
                <select className={inputCls} value={form.region} onChange={setRegion}>
                  <option value="">Selecciona…</option>
                  {PV_REGIONES.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </Campo>
              <Campo
                label="Comuna"
                hint={form.region ? 'Escribe o elige de la lista.' : 'Selecciona primero la región.'}
              >
                <input
                  className={inputCls}
                  list="dl-comunas"
                  value={form.comuna}
                  onChange={set('comuna')}
                  disabled={!form.region}
                  placeholder={form.region ? 'Comuna' : 'Opcional'}
                  maxLength={120}
                />
                <datalist id="dl-comunas">
                  {comunas.map((c) => (
                    <option key={c} value={c} />
                  ))}
                </datalist>
              </Campo>
            </div>

            <Campo label="Descripción del problema o solicitud" req>
              <textarea
                className={`${inputCls} min-h-[120px] resize-y`}
                value={form.descripcion}
                onChange={set('descripcion')}
                placeholder="Describe la falla, el servicio requerido o el motivo de la solicitud con el mayor detalle posible."
                maxLength={5000}
              />
            </Campo>

            <Campo
              label="Observaciones"
              hint="Opcional — cualquier dato adicional que quieras agregar."
            >
              <textarea
                className={`${inputCls} min-h-[80px] resize-y`}
                value={form.observaciones}
                onChange={set('observaciones')}
                placeholder="Información complementaria (horarios de atención, referencias, etc.)"
                maxLength={5000}
              />
            </Campo>

            {error && (
              <div className="flex items-start gap-2 bg-red-50 border border-red-200 rounded-xl px-4 py-3 text-sm text-red-700">
                <AlertCircle size={18} className="shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={!puedeEnviar || enviando}
              className="w-full flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-orange-500 hover:bg-orange-600 disabled:opacity-50 disabled:cursor-not-allowed text-white font-bold text-sm transition"
            >
              <Send size={16} /> {enviando ? 'Enviando…' : 'Enviar solicitud'}
            </button>
            <p className="text-[11px] text-center text-slate-400">
              PTM Health Care · Los datos enviados se usan únicamente para gestionar tu solicitud de
              servicio.
            </p>
          </form>
        )}
      </div>
    </div>
  );
}
