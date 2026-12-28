import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowUpCircle, FileText, LogOut, Plus, RefreshCw } from 'lucide-react';
import { rendicionesApp, friendlyError } from '../rendicionesAppService';
import { APP_VERSION, getInstalledVersion } from '../otaUpdater';

const money = (value) => `$ ${Number(value || 0).toLocaleString('es-CL')}`;

export default function MisRendiciones({
  context,
  online,
  onNew,
  onOpen,
  onLogout,
  onCheckUpdate,
  onSecretTrigger
}) {
  const [items, setItems] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [version, setVersion] = useState(APP_VERSION);
  const tapRef = useRef({ count: 0, lastAt: 0 });

  const handleSecretTap = () => {
    if (!onSecretTrigger) return;
    const now = Date.now();
    const nextCount = now - tapRef.current.lastAt < 2500 ? tapRef.current.count + 1 : 1;
    tapRef.current = { count: nextCount, lastAt: now };
    if (nextCount >= 5) {
      tapRef.current = { count: 0, lastAt: 0 };
      onSecretTrigger();
    }
  };

  useEffect(() => {
    getInstalledVersion().then(setVersion);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await rendicionesApp.misRendiciones(50);
      setItems(Array.isArray(data) ? data : []);
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <>
      <header className="ra-navy-header">
        <div className="ra-navy-header-inner">
          <div className="ra-brand-badge" aria-hidden="true" onClick={handleSecretTap}>
            ✓
          </div>
          <div className="ra-navy-titles">
            <h1>CCO Rendiciones</h1>
            <p>{context.tecnico?.nombre || context.usuario?.nombre} · Sesión iniciada</p>
          </div>
          <div className="ra-header-actions">
            <button
              type="button"
              className="ra-navy-btn"
              onClick={load}
              disabled={loading || !online}
              aria-label="Actualizar"
            >
              <RefreshCw size={17} className={loading ? 'ra-spin' : ''} />
            </button>
            <button
              type="button"
              className="ra-navy-btn"
              onClick={onLogout}
              aria-label="Cerrar sesión"
            >
              <LogOut size={17} />
            </button>
          </div>
        </div>
      </header>

      <main className="ra-shell">
        <div className="ra-page-intro">
          <div>
            <h2>Mis rendiciones</h2>
            <p>Historial de rendiciones enviadas a CCO</p>
          </div>
        </div>

        {!context.envios_habilitados && (
          <div className="ra-banner-warn" role="alert">
            Los envíos desde la APK están deshabilitados temporalmente por administración.
          </div>
        )}

        {error && (
          <section className="ra-card ra-status">
            <p className="ra-error">{error}</p>
            <button type="button" className="ra-btn" onClick={load} disabled={!online}>
              Reintentar
            </button>
          </section>
        )}

        {!error && items === null && (
          <section className="ra-center ra-inline-loading">
            <span className="ra-spinner" />
            <p className="ra-muted">Cargando rendiciones…</p>
          </section>
        )}

        {!error && items && items.length === 0 && (
          <section className="ra-card ra-empty">
            <FileText size={32} />
            <h2>Sin rendiciones todavía</h2>
            <p className="ra-muted">Presiona el botón de abajo para registrar tu primera rendición.</p>
          </section>
        )}

        {!error && items && items.length > 0 && (
          <ul className="ra-list">
            {items.map((r) => {
              const abierta = r.estado === 'Abierta';
              return (
                <li key={r.id}>
                  <button
                    type="button"
                    className="ra-list-item"
                    style={
                      abierta
                        ? { borderColor: '#f36b10', background: '#fffaf5' }
                        : undefined
                    }
                    onClick={() => onOpen(r.id)}
                  >
                    <div className="ra-list-top">
                      <strong>{r.folio_texto}</strong>
                      <span
                        className={`ra-badge ${
                          abierta
                            ? 'ra-badge-pending'
                            : r.cabecera_completa
                              ? 'ra-badge-ok'
                              : 'ra-badge-pending'
                        }`}
                        style={
                          abierta
                            ? { background: '#ffedd5', color: '#c2410c', fontWeight: 800 }
                            : undefined
                        }
                      >
                        {abierta ? 'En curso · Abierta' : r.estado}
                      </span>
                    </div>
                    <div className="ra-list-mid">
                      <span>{new Date(`${r.fecha_rendicion}T12:00:00`).toLocaleDateString('es-CL')}</span>
                      <strong>{money(r.total)}</strong>
                    </div>
                    <div className="ra-list-meta">
                      <span>{r.items} gasto(s)</span>
                      <span>·</span>
                      <span>{r.fotos} foto(s)</span>
                      {r.ticket_numero && (
                        <>
                          <span>·</span>
                          <span style={{ color: '#3730a3', fontWeight: 700 }}>{r.ticket_numero}</span>
                        </>
                      )}
                    </div>
                    {abierta && (
                      <div style={{ marginTop: 6, fontSize: 12, fontWeight: 700, color: '#c2410c' }}>
                        Toca para agregar más gastos o finalizar →
                      </div>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        )}

        <div className="ra-version-bar">
          <span onClick={handleSecretTap}>CCO Rendiciones · v{version}</span>
          {onCheckUpdate && (
            <button
              type="button"
              className="ra-version-btn"
              onClick={onCheckUpdate}
              disabled={!online}
            >
              <ArrowUpCircle size={14} /> Buscar actualización
            </button>
          )}
        </div>

        <div className="ra-fab-bar">
          <button
            type="button"
            className="ra-btn ra-btn-fab"
            onClick={onNew}
            disabled={!context.envios_habilitados}
          >
            <Plus size={20} /> Nueva rendición
          </button>
        </div>
      </main>
    </>
  );
}
