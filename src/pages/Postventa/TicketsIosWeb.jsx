import { useEffect, useState } from 'react';
import { Navigate, useLocation, Link } from 'react-router-dom';
import { LogOut, Receipt, Share, Ticket, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import Postventa from './Postventa';

const IOS_INSTALL_DISMISSED_KEY = 'cco_tickets_ios_install_dismissed';

function isIosSafariBrowser() {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const isIos =
    /iPad|iPhone|iPod/.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isStandalone =
    window.navigator.standalone === true ||
    window.matchMedia?.('(display-mode: standalone)').matches;
  return isIos && !isStandalone;
}

/**
 * Contenedor Web móvil / PWA para iPhone (iOS) y navegadores en /app-tickets.
 * Usa la misma autenticación CCO (correo, clave, MFA y permisos) y expone el módulo
 * completo de Tickets Postventa en una shell limpia sin barra lateral de escritorio.
 */
export default function TicketsIosWeb() {
  const { isAuthenticated, loading, user, logout, canAccessRoute } = useAuth();
  const location = useLocation();
  const [showIosHint, setShowIosHint] = useState(() => {
    if (!isIosSafariBrowser()) return false;
    try {
      return sessionStorage.getItem(IOS_INSTALL_DISMISSED_KEY) !== '1';
    } catch {
      return true;
    }
  });

  useEffect(() => {
    const prevTitle = document.title;
    document.title = 'Tickets Postventa CCO — PTM';

    let manifestLink = document.querySelector('link[rel="manifest"]');
    const prevManifestHref = manifestLink?.getAttribute('href') || null;
    if (!manifestLink) {
      manifestLink = document.createElement('link');
      manifestLink.setAttribute('rel', 'manifest');
      document.head.appendChild(manifestLink);
    }
    manifestLink.setAttribute('href', '/manifest-tickets.webmanifest');

    let appleTitle = document.querySelector('meta[name="apple-mobile-web-app-title"]');
    const prevAppleTitle = appleTitle?.getAttribute('content') || null;
    if (!appleTitle) {
      appleTitle = document.createElement('meta');
      appleTitle.setAttribute('name', 'apple-mobile-web-app-title');
      document.head.appendChild(appleTitle);
    }
    appleTitle.setAttribute('content', 'Tickets CCO');

    let appleCapable = document.querySelector('meta[name="apple-mobile-web-app-capable"]');
    if (!appleCapable) {
      appleCapable = document.createElement('meta');
      appleCapable.setAttribute('name', 'apple-mobile-web-app-capable');
      document.head.appendChild(appleCapable);
    }
    appleCapable.setAttribute('content', 'yes');

    return () => {
      document.title = prevTitle;
      if (prevManifestHref && manifestLink) manifestLink.setAttribute('href', prevManifestHref);
      if (prevAppleTitle && appleTitle) appleTitle.setAttribute('content', prevAppleTitle);
    };
  }, []);

  const dismissHint = () => {
    setShowIosHint(false);
    try {
      sessionStorage.setItem(IOS_INSTALL_DISMISSED_KEY, '1');
    } catch {
      /* ignore */
    }
  };

  if (loading) {
    return (
      <div className="min-h-[100dvh] flex items-center justify-center bg-slate-50 text-slate-600 text-sm font-medium">
        Cargando Tickets CCO…
      </div>
    );
  }

  if (!isAuthenticated) {
    return (
      <Navigate
        to="/login"
        replace
        state={{ from: { pathname: location.pathname, search: location.search } }}
      />
    );
  }

  const allowed =
    canAccessRoute('/postventa') || user?.rol === 'ADMIN' || user?.es_admin_delegado;

  return (
    <div className="min-h-[100dvh] bg-slate-50 flex flex-col">
      {showIosHint && (
        <div
          role="region"
          aria-label="Instalar en iPhone"
          className="sticky top-0 z-50 bg-[#0c1d38] text-white px-3.5 py-2.5 border-b border-white/10 shadow-md"
          style={{ paddingTop: 'max(0.625rem, env(safe-area-inset-top, 0px))' }}
        >
          <div className="max-w-3xl mx-auto flex items-center justify-between gap-2.5 text-xs leading-snug">
            <div className="flex items-center gap-2 min-w-0">
              <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#f36b10] text-white">
                <Share size={14} />
              </span>
              <p className="m-0 text-slate-100">
                <strong className="text-white">Instalar en iPhone:</strong> toca{' '}
                <strong className="text-orange-300">Compartir</strong> y elige{' '}
                <strong className="text-white">«Agregar a pantalla de inicio»</strong>.
              </p>
            </div>
            <button
              type="button"
              onClick={dismissHint}
              aria-label="Cerrar aviso"
              className="p-1 rounded-lg text-slate-300 hover:bg-white/10 hover:text-white shrink-0"
            >
              <X size={15} />
            </button>
          </div>
        </div>
      )}

      <header
        className="sticky top-0 z-40 bg-[#0c1d38] text-white border-b border-white/10 shadow-sm"
        style={{
          paddingTop: showIosHint ? '0.625rem' : 'max(0.625rem, env(safe-area-inset-top, 0px))'
        }}
      >
        <div className="max-w-7xl mx-auto px-3.5 sm:px-5 pb-2.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#f36b10] text-white shadow-sm">
              <Ticket size={18} />
            </span>
            <div className="min-w-0">
              <h1 className="text-sm sm:text-base font-bold leading-tight truncate text-white m-0">
                Tickets Postventa CCO
              </h1>
              <p className="text-[11px] text-slate-300 truncate m-0">
                {user?.nombre || user?.email}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <Link
              to="/app-rendiciones"
              className="inline-flex items-center gap-1.5 rounded-lg bg-white/10 hover:bg-white/15 px-2.5 py-1.5 text-xs font-semibold text-white transition"
              title="Ir a Rendiciones"
            >
              <Receipt size={14} />
              <span className="hidden sm:inline">Rendiciones</span>
            </Link>
            <button
              type="button"
              onClick={logout}
              className="inline-flex items-center justify-center h-8 w-8 rounded-lg bg-white/10 hover:bg-white/15 text-slate-200 hover:text-white transition"
              aria-label="Cerrar sesión"
              title="Cerrar sesión"
            >
              <LogOut size={15} />
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 w-full max-w-7xl mx-auto px-2.5 sm:px-5 py-3 sm:py-5">
        {allowed ? (
          <Postventa />
        ) : (
          <section className="max-w-md mx-auto mt-10 bg-white rounded-2xl border border-slate-200 p-6 text-center shadow-sm">
            <h2 className="text-base font-bold text-slate-900 mb-1">Sin acceso a Postventa</h2>
            <p className="text-sm text-slate-600 mb-4">
              Tu cuenta CCO no tiene permiso habilitado para el módulo de Tickets Postventa.
            </p>
            <button
              type="button"
              onClick={logout}
              className="inline-flex items-center gap-2 rounded-xl bg-[#0c1d38] px-4 py-2 text-sm font-semibold text-white"
            >
              <LogOut size={15} /> Cerrar sesión
            </button>
          </section>
        )}
      </main>
    </div>
  );
}
