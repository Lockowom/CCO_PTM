import { useEffect, useState } from 'react';
import { Share, X } from 'lucide-react';
import RendicionesApp from './RendicionesApp';

const IOS_INSTALL_DISMISSED_KEY = 'cco_rendiciones_ios_install_dismissed';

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
 * Contenedor Web / PWA para iPhone (iOS) y navegadores en /app-rendiciones.
 * Expone exactamente la misma aplicación, login CCO, TOTP y pantallas que la APK Android.
 */
export default function RendicionesIosWeb() {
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
    document.title = 'Rendiciones CCO — PTM';

    let manifestLink = document.querySelector('link[rel="manifest"]');
    const prevManifestHref = manifestLink?.getAttribute('href') || null;
    if (!manifestLink) {
      manifestLink = document.createElement('link');
      manifestLink.setAttribute('rel', 'manifest');
      document.head.appendChild(manifestLink);
    }
    manifestLink.setAttribute('href', '/manifest-rendiciones.webmanifest');

    let appleTitle = document.querySelector('meta[name="apple-mobile-web-app-title"]');
    const prevAppleTitle = appleTitle?.getAttribute('content') || null;
    if (!appleTitle) {
      appleTitle = document.createElement('meta');
      appleTitle.setAttribute('name', 'apple-mobile-web-app-title');
      document.head.appendChild(appleTitle);
    }
    appleTitle.setAttribute('content', 'Rendiciones CCO');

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

  return (
    <div className="min-h-[100dvh] bg-[#f6f8fb]">
      {showIosHint && (
        <div
          role="region"
          aria-label="Instalar en iPhone"
          className="sticky top-0 z-50 bg-[#0c1d38] text-white px-3.5 py-2.5 border-b border-white/10 shadow-md"
          style={{ paddingTop: 'max(0.625rem, env(safe-area-inset-top, 0px))' }}
        >
          <div className="max-w-lg mx-auto flex items-center justify-between gap-2.5 text-xs leading-snug">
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
      <RendicionesApp />
    </div>
  );
}
