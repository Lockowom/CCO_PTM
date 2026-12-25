import { useEffect, useState } from 'react';
import { ArrowUpCircle, Download, RefreshCw } from 'lucide-react';

const COUNTDOWN_SECONDS = 4;

export default function RendicionesUpdateOverlay({ updateInfo, onApplyNow }) {
  const [countdown, setCountdown] = useState(COUNTDOWN_SECONDS);
  const [applying, setApplying] = useState(false);

  const phase = applying ? 'applying' : updateInfo?.phase;

  useEffect(() => {
    if (updateInfo?.phase === 'ready') {
      setApplying(false);
      setCountdown(COUNTDOWN_SECONDS);
    }
  }, [updateInfo?.phase, updateInfo?.version]);

  useEffect(() => {
    if (phase !== 'ready') return;
    if (countdown <= 0) {
      setApplying(true);
      onApplyNow?.(updateInfo?.bundleId);
      return;
    }
    const timer = setTimeout(() => setCountdown((c) => c - 1), 1000);
    return () => clearTimeout(timer);
  }, [phase, countdown, onApplyNow, updateInfo?.bundleId]);

  if (!updateInfo || !phase || phase === 'error') return null;

  if (phase === 'downloading') {
    const pct = Math.max(0, Math.min(100, Number(updateInfo.percent ?? 0)));
    return (
      <div className="ra-ota-pill-wrap" role="status" aria-live="polite">
        <div className="ra-ota-pill">
          <div className="ra-ota-pill-row">
            <div className="ra-ota-icon" aria-hidden="true">
              <Download size={18} />
            </div>
            <div className="ra-ota-pill-text">
              <strong>Descargando actualización</strong>
              <span>
                Versión v{updateInfo.version} · {pct}%
              </span>
            </div>
            <span className="ra-ota-pct">{pct}%</span>
          </div>
          <div className="ra-ota-bar">
            <div className="ra-ota-bar-fill" style={{ width: `${pct}%` }} />
          </div>
        </div>
      </div>
    );
  }

  const r = 46;
  const circ = 2 * Math.PI * r;
  const progress = phase === 'applying' ? 1 : (COUNTDOWN_SECONDS - countdown) / COUNTDOWN_SECONDS;
  const dashOffset = circ * (1 - progress);

  return (
    <div className="ra-ota-fullscreen" role="alertdialog" aria-modal="true">
      <div className="ra-ota-modal">
        <div className="ra-ota-top-bar" />
        <div className="ra-ota-modal-body">
          <div className="ra-ota-brand">
            <span className="ra-brand-badge" aria-hidden="true">
              ✓
            </span>
            <span>CCO Rendiciones</span>
          </div>

          <div className="ra-ota-ring">
            <svg viewBox="0 0 110 110" width="110" height="110">
              <circle cx="55" cy="55" r={r} fill="none" stroke="rgba(255,255,255,0.12)" strokeWidth="7" />
              <circle
                cx="55"
                cy="55"
                r={r}
                fill="none"
                stroke="#ff6d00"
                strokeWidth="7"
                strokeLinecap="round"
                strokeDasharray={circ}
                strokeDashoffset={dashOffset}
                transform="rotate(-90 55 55)"
                style={{ transition: 'stroke-dashoffset 0.8s ease' }}
              />
            </svg>
            <div className="ra-ota-ring-center">
              {phase === 'applying' ? (
                <RefreshCw size={28} className="ra-spin" />
              ) : (
                <strong>{countdown}</strong>
              )}
            </div>
          </div>

          <h3>{phase === 'applying' ? 'Aplicando actualización' : 'Actualización lista'}</h3>
          <p>
            {phase === 'applying'
              ? `Instalando v${updateInfo.version}… No cierres la app.`
              : `Nueva versión v${updateInfo.version} descargada. Se aplicará automáticamente en ${countdown}s.`}
          </p>

          {phase === 'ready' && (
            <button
              type="button"
              className="ra-btn ra-btn-full"
              onClick={() => {
                setApplying(true);
                onApplyNow?.(updateInfo.bundleId);
              }}
            >
              <ArrowUpCircle size={18} /> Actualizar ahora
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
