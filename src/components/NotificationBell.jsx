import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeftRight,
  ArrowRight,
  Bell,
  BellRing,
  Calendar,
  Check,
  CheckCheck,
  Receipt,
  ShieldCheck,
  UserPlus,
  Wrench,
  X
} from 'lucide-react';
import { misNotificaciones, marcarLeida, marcarTodasLeidas } from '../services/eventosService';
import { Logger } from '../lib/logger';
import { useAuth } from '../context/AuthContext';

const fmt = (ts) => {
  if (!ts) return '';
  const d = new Date(ts);
  return isNaN(d)
    ? ''
    : d.toLocaleString('es-CL', {
        day: '2-digit',
        month: '2-digit',
        hour: '2-digit',
        minute: '2-digit'
      });
};

const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

function getNotifVisual(n) {
  const p = n?.payload || {};
  const tipo = String(p.tipo || p.type || '').toUpperCase();
  const route = String(p.route || '');
  const titulo = String(n?.titulo || '').toLowerCase();

  if (tipo.includes('OBS_ALERT') || p.severity === 'critical' || titulo.includes('critical')) {
    return { Icon: AlertTriangle, cls: 'bg-rose-50 text-rose-600 border-rose-100', tag: 'Alerta' };
  }
  if (tipo.includes('USUARIO_TECNICO')) {
    return {
      Icon: UserPlus,
      cls:
        tipo === 'USUARIO_TECNICO_LISTO'
          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
          : 'bg-orange-50 text-orange-600 border-orange-200',
      tag: tipo === 'USUARIO_TECNICO_LISTO' ? 'Acceso listo' : 'Usuario Técnico'
    };
  }
  if (tipo.includes('TRASPASO') || route.includes('/traspasos')) {
    return {
      Icon: ArrowLeftRight,
      cls: 'bg-amber-50 text-amber-600 border-amber-100',
      tag: 'Traspaso'
    };
  }
  if (tipo.includes('AGENDAMIENTO')) {
    return {
      Icon: Calendar,
      cls: 'bg-sky-50 text-sky-600 border-sky-100',
      tag: 'Agendamiento'
    };
  }
  if (tipo.includes('RENDICION') || route.includes('/rendiciones')) {
    return {
      Icon: Receipt,
      cls: 'bg-indigo-50 text-indigo-600 border-indigo-100',
      tag: 'Rendición'
    };
  }
  if (tipo.includes('CALIDAD') || route.includes('/quality')) {
    return {
      Icon: ShieldCheck,
      cls: 'bg-emerald-50 text-emerald-600 border-emerald-100',
      tag: 'Calidad'
    };
  }
  if (tipo.includes('POSTVENTA') || route.includes('/postventa') || titulo.includes('ticket')) {
    return {
      Icon: Wrench,
      cls: 'bg-orange-50 text-orange-600 border-orange-100',
      tag: 'Postventa'
    };
  }
  return { Icon: Bell, cls: 'bg-slate-100 text-slate-600 border-slate-200', tag: 'Aviso' };
}

function formatNotifMessage(n) {
  const p = n?.payload || {};
  const raw = String(n?.mensaje || '').trim();
  if (UUID_RE.test(raw) && (p.folio || p.numero || p.nota)) {
    const folio = p.folio || p.numero || p.nota;
    const parts = [p.cliente, p.equipo_modelo, p.prioridad ? `Prioridad ${p.prioridad}` : ''].filter(
      Boolean
    );
    return parts.length ? `${folio} · ${parts.join(' · ')}` : raw.replace(UUID_RE, folio);
  }
  return raw;
}

const VIEWPORT_GAP = 12;
const DESKTOP_PANEL_WIDTH = 384;
const REFRESH_DEDUPE_MS = 5000;

function NotificationBellView({
  variant = 'icon',
  collapsed = false,
  className = '',
  canAccessRoute = null,
  authState
}) {
  const nav = useNavigate();
  const { isAuthenticated, loading, user } = authState;
  const [items, setItems] = useState([]);
  const [open, setOpen] = useState(false);
  const [panelPosition, setPanelPosition] = useState({ left: 0, top: VIEWPORT_GAP });
  const triggerRef = useRef(null);
  const panelRef = useRef(null);
  const lastRequestedAtRef = useRef(0);
  const isSidebar = variant === 'sidebar';
  const canOpenCenter = typeof canAccessRoute === 'function' && canAccessRoute('/admin/eventos');

  const load = useCallback(async ({ force = false } = {}) => {
    if (loading || !isAuthenticated || !user?.id) {
      setItems([]);
      lastRequestedAtRef.current = 0;
      return;
    }

    const now = Date.now();
    if (!force && now - lastRequestedAtRef.current < REFRESH_DEDUPE_MS) return;
    lastRequestedAtRef.current = now;

    try {
      setItems(await misNotificaciones());
    } catch (error) {
      Logger.error(error, {
        module: 'eventos',
        screen: 'NotificationBell',
        action: 'mis_notificaciones_load',
        message: 'Falló la carga de notificaciones en la campana'
      });
    }
  }, [isAuthenticated, loading, user?.id]);

  useEffect(() => {
    if (loading || !isAuthenticated || !user?.id) {
      setItems([]);
      return undefined;
    }
    const initialLoad = window.setTimeout(load, 3000);
    const runIfVisible = () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      load();
    };
    const t = setInterval(runIfVisible, 180000);
    const onVisibility = () => {
      if (typeof document !== 'undefined' && !document.hidden) load();
    };
    const onFocus = () => load();
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', onFocus);
    return () => {
      clearTimeout(initialLoad);
      clearInterval(t);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', onFocus);
    };
  }, [isAuthenticated, load, loading, user?.id]);

  useEffect(() => {
    if (!open || typeof document === 'undefined') return undefined;
    const previousOverflow = document.body.style.overflow;
    if (window.matchMedia?.('(max-width: 639px)').matches) document.body.style.overflow = 'hidden';
    const handleKeyDown = (event) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      setOpen(false);
      triggerRef.current?.focus();
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  useLayoutEffect(() => {
    if (!open || !isSidebar || !triggerRef.current) return undefined;
    const updatePosition = () => {
      const anchor = triggerRef.current?.getBoundingClientRect();
      if (!anchor) return;
      const panelHeight = panelRef.current?.offsetHeight || Math.min(window.innerHeight * 0.7, 544);
      const maxTop = Math.max(VIEWPORT_GAP, window.innerHeight - panelHeight - VIEWPORT_GAP);
      const maxLeft = Math.max(
        VIEWPORT_GAP,
        window.innerWidth - DESKTOP_PANEL_WIDTH - VIEWPORT_GAP
      );
      setPanelPosition({
        left: Math.min(anchor.right + 8, maxLeft),
        top: Math.min(Math.max(VIEWPORT_GAP, anchor.top), maxTop)
      });
    };
    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [isSidebar, items.length, open]);

  const leer = async (id) => {
    await marcarLeida(id);
    setItems((current) => current.filter((item) => item.id !== id));
  };
  const todas = async () => {
    await marcarTodasLeidas();
    setItems([]);
  };
  const abrir = async (notificacion) => {
    await leer(notificacion.id);
    const ruta = notificacion.payload?.route;
    if (ruta && (!canAccessRoute || canAccessRoute(ruta))) {
      setOpen(false);
      nav(ruta);
    }
  };

  const panel = open ? (
    <>
      <div
        className="fixed inset-0 z-40 bg-slate-950/30 backdrop-blur-[2px] sm:bg-transparent sm:backdrop-blur-none"
        onClick={() => setOpen(false)}
        aria-hidden="true"
      />
      <section
        ref={panelRef}
        aria-label="Centro de notificaciones"
        className={`notification-sheet anim-fade-up z-50 max-h-[min(78dvh,42rem)] overflow-hidden rounded-[1.75rem] border border-white/80 bg-white shadow-[0_28px_80px_-24px_rgba(15,23,42,.65)] ${
          isSidebar
            ? 'fixed inset-x-3 bottom-[max(.75rem,calc(.75rem+var(--sab)))] sm:inset-auto sm:w-96 sm:max-h-[min(70vh,34rem)] sm:rounded-3xl'
            : 'fixed inset-x-3 bottom-[max(.75rem,calc(.75rem+var(--sab)))] sm:absolute sm:inset-x-auto sm:bottom-auto sm:right-0 sm:top-full sm:mt-2 sm:w-96 sm:max-h-[34rem] sm:rounded-3xl'
        }`}
        style={
          isSidebar
            ? {
                '--notification-panel-left': `${panelPosition.left}px`,
                '--notification-panel-top': `${panelPosition.top}px`
              }
            : undefined
        }
      >
        <style>
          {isSidebar
            ? '@media (min-width: 640px){.notification-sheet{left:var(--notification-panel-left)!important;top:var(--notification-panel-top)!important;right:auto!important;bottom:auto!important}}'
            : ''}
        </style>
        <header className="border-b border-slate-100 bg-gradient-to-br from-slate-950 via-slate-900 to-emerald-950 px-4 py-4 text-white">
          <div className="flex items-start justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-white/10 ring-1 ring-white/15">
                <BellRing size={19} className="text-emerald-300" />
              </span>
              <div className="min-w-0">
                <h2 className="text-sm font-black">Centro de notificaciones</h2>
                <p className="mt-0.5 text-[11px] font-semibold text-slate-300">
                  {items.length
                    ? `${items.length} tarea${items.length === 1 ? '' : 's'} por revisar`
                    : 'Todo está al día'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                triggerRef.current?.focus();
              }}
              className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-white/10 text-white/80 transition hover:bg-white/20"
              aria-label="Cerrar notificaciones"
            >
              <X size={17} />
            </button>
          </div>
        </header>

        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-2.5">
          <span className="text-[10px] font-black uppercase tracking-[0.16em] text-slate-400">
            Pendientes
          </span>
          {items.length > 0 && (
            <button
              type="button"
              onClick={todas}
              className="inline-flex min-h-9 items-center gap-1 rounded-xl px-2 text-[11px] font-black text-emerald-600 hover:bg-emerald-50 hover:text-emerald-700"
            >
              <CheckCheck size={13} /> Marcar todas
            </button>
          )}
        </div>

        {items.length === 0 ? (
          <div className="px-5 py-12 text-center">
            <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-emerald-50 text-emerald-500">
              <CheckCheck size={24} />
            </span>
            <p className="mt-3 text-sm font-black text-slate-700">Sin pendientes nuevas</p>
            <p className="mt-1 text-xs text-slate-400">Te avisaremos cuando llegue una tarea.</p>
          </div>
        ) : (
          <div className="max-h-[calc(min(78dvh,42rem)-10.5rem)] space-y-2.5 overflow-y-auto bg-slate-50/70 p-3 sm:max-h-96">
            {items.map((notificacion) => {
              const { Icon, cls, tag } = getNotifVisual(notificacion);
              const p = notificacion.payload || {};
              const folio = p.folio || p.numero || null;
              const mensajeLimpio = formatNotifMessage(notificacion);
              const navegable = Boolean(p.route);
              return (
                <article
                  key={notificacion.id}
                  onClick={() => abrir(notificacion)}
                  className={`flex items-start gap-3 rounded-2xl border border-slate-200/80 bg-white p-3.5 shadow-sm transition hover:border-emerald-300 hover:shadow-md active:scale-[.99] ${navegable ? 'cursor-pointer' : ''}`}
                >
                  <span
                    className={`mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-xl border ${cls}`}
                  >
                    <Icon size={16} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5 mb-1">
                      <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[9px] font-black uppercase tracking-wider text-slate-600">
                        {tag}
                      </span>
                      {folio && !String(notificacion.titulo || '').includes(String(folio)) && (
                        <span className="rounded-md bg-orange-50 border border-orange-200 px-1.5 py-0.5 text-[9px] font-mono font-black text-orange-700">
                          {folio}
                        </span>
                      )}
                      {p.prioridad && (
                        <span
                          className={`rounded-md px-1.5 py-0.5 text-[9px] font-black uppercase ${
                            String(p.prioridad).toLowerCase() === 'alta' ||
                            String(p.prioridad).toLowerCase() === 'urgente'
                              ? 'bg-rose-50 text-rose-700 border border-rose-200'
                              : 'bg-slate-50 text-slate-500 border border-slate-200'
                          }`}
                        >
                          {p.prioridad}
                        </span>
                      )}
                    </div>
                    <div className="text-[13px] font-black leading-snug text-slate-900">
                      {notificacion.titulo}
                    </div>
                    <div className="mt-1 line-clamp-3 text-[12px] leading-relaxed text-slate-600 break-words">
                      {mensajeLimpio}
                    </div>
                    <div className="mt-2 flex items-center justify-between gap-2 text-[10px] font-bold text-slate-400">
                      <span>{fmt(notificacion.creado_en)}</span>
                      {navegable && (
                        <span className="inline-flex items-center gap-0.5 text-emerald-600 font-black">
                          Abrir <ArrowRight size={11} />
                        </span>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={(event) => {
                      event.stopPropagation();
                      leer(notificacion.id);
                    }}
                    title="Marcar leída"
                    aria-label={`Marcar leída: ${notificacion.titulo}`}
                    className="grid h-8 w-8 shrink-0 place-items-center rounded-xl text-slate-300 hover:bg-emerald-50 hover:text-emerald-600"
                  >
                    <Check size={15} />
                  </button>
                </article>
              );
            })}
          </div>
        )}

        {canOpenCenter && (
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              nav('/admin/eventos');
            }}
            className="flex min-h-12 w-full items-center justify-center gap-2 border-t border-slate-100 px-4 text-[12px] font-black text-slate-600 hover:bg-slate-50"
          >
            Ver centro completo <ArrowRight size={14} />
          </button>
        )}
      </section>
    </>
  ) : null;

  return (
    <div className={`${isSidebar ? 'w-full' : 'relative'} ${className}`}>
      <button
        ref={triggerRef}
        type="button"
        aria-label={`Notificaciones${items.length ? `, ${items.length} pendientes` : ''}`}
        aria-expanded={open}
        onClick={() => {
          setOpen((current) => !current);
          if (!open) load();
        }}
        title={collapsed || !isSidebar ? 'Notificaciones' : undefined}
        className={`relative flex items-center rounded-xl border border-transparent text-[var(--text-muted)] transition-colors hover:border-[var(--sidebar-border)] hover:bg-[var(--sidebar-hover)] hover:text-[var(--text-primary)] active:scale-[.98] ${
          isSidebar
            ? collapsed
              ? 'mx-auto min-h-10 w-11 justify-center'
              : 'min-h-10 w-full gap-2.5 px-2.5'
            : 'min-h-11 min-w-11 justify-center rounded-2xl hover:border-slate-200 hover:bg-slate-50'
        }`}
      >
        <Bell size={18} className="shrink-0" />
        {isSidebar && !collapsed && (
          <span className="min-w-0 flex-1 text-left text-[11px] font-bold">Notificaciones</span>
        )}
        {items.length > 0 && (
          <span
            className={`${isSidebar && !collapsed ? 'static' : 'absolute right-0 top-0'} grid h-4 min-w-4 place-items-center rounded-full bg-orange-500 px-1 text-[9px] font-black text-white ring-2 ring-white`}
            aria-label={`${items.length} notificaciones pendientes`}
          >
            {items.length > 9 ? '9+' : items.length}
          </span>
        )}
      </button>

      {open && (isSidebar ? createPortal(panel, document.body) : panel)}
    </div>
  );
}

const NotificationBellFromContext = (props) => {
  const authState = useAuth();
  return (
    <NotificationBellView
      {...props}
      canAccessRoute={props.canAccessRoute || authState.canAccessRoute}
      authState={authState}
    />
  );
};

export default function NotificationBell(props) {
  return props.authState ? (
    <NotificationBellView {...props} />
  ) : (
    <NotificationBellFromContext {...props} />
  );
}
