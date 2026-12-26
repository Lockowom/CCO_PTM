import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Database,
  Eye,
  FileText,
  HardDrive,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  X
} from 'lucide-react';
import { toast } from 'sonner';
import { rendicionesApp, friendlyError } from '../rendicionesAppService';

const money = (value) => `$ ${Number(value || 0).toLocaleString('es-CL')}`;

function formatBytes(bytes) {
  const n = Number(bytes || 0);
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function barColor(pct) {
  const v = Number(pct || 0);
  if (v >= 85) return '#dc2626';
  if (v >= 65) return '#d97706';
  return '#0c9b62';
}

export default function AdminPrivado({ online, onBack, onOpenDetalle }) {
  const [tab, setTab] = useState('capacidad');
  const [cap, setCap] = useState(null);
  const [lista, setLista] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [confirmTarget, setConfirmTarget] = useState(null);
  const [deletingId, setDeletingId] = useState(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [capData, listData] = await Promise.all([
        rendicionesApp.adminCapacidad(),
        rendicionesApp.adminListar(150)
      ]);
      setCap(capData || null);
      setLista(Array.isArray(listData) ? listData : []);
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const filtered = useMemo(() => {
    if (!Array.isArray(lista)) return [];
    const q = query.trim().toLowerCase();
    if (!q) return lista;
    return lista.filter((r) => {
      const haystack = [
        r.folio_texto,
        r.solicitante_tecnico_nombre,
        r.responsable_nombre,
        r.tecnico,
        r.creado_por_nombre,
        r.creado_por_correo,
        r.estado,
        r.ticket_numero,
        r.ticket_cliente
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [lista, query]);

  const handleDelete = async () => {
    if (!confirmTarget) return;
    const target = confirmTarget;
    setDeletingId(target.id);
    try {
      await rendicionesApp.adminEliminar(target.id);
      toast.success(`Rendición ${target.folio_texto} eliminada`);
      setConfirmTarget(null);
      setLista((prev) => (Array.isArray(prev) ? prev.filter((item) => item.id !== target.id) : prev));
      // Refrescar métricas de capacidad tras liberar registros/fotos
      rendicionesApp
        .adminCapacidad()
        .then(setCap)
        .catch(() => {});
    } catch (e) {
      toast.error(friendlyError(e));
    } finally {
      setDeletingId(null);
    }
  };

  const maxTableBytes = useMemo(() => {
    const tables = cap?.top_tablas || [];
    return Math.max(1, ...tables.map((t) => Number(t.bytes || 0)));
  }, [cap]);

  return (
    <>
      <header className="ra-navy-header" style={{ background: '#091529' }}>
        <div className="ra-navy-header-inner">
          <button
            type="button"
            className="ra-navy-btn"
            onClick={onBack}
            aria-label="Volver"
          >
            <ArrowLeft size={18} />
          </button>
          <div className="ra-navy-titles">
            <h1 style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <ShieldCheck size={16} color="#fb923c" /> Control privado
            </h1>
            <p>Monitoreo BD · Gestión global de rendiciones</p>
          </div>
          <div className="ra-header-actions">
            <button
              type="button"
              className="ra-navy-btn"
              onClick={loadAll}
              disabled={loading || !online}
              aria-label="Actualizar"
            >
              <RefreshCw size={17} className={loading ? 'ra-spin' : ''} />
            </button>
          </div>
        </div>
      </header>

      <main className="ra-shell" style={{ paddingBottom: 32 }}>
        {/* Selector de pestañas */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: '1fr 1fr',
            gap: 8,
            background: '#e8eef6',
            padding: 4,
            borderRadius: 12,
            marginBottom: 14
          }}
        >
          <button
            type="button"
            onClick={() => setTab('capacidad')}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
              padding: '10px 12px',
              borderRadius: 9,
              border: 'none',
              fontWeight: 700,
              fontSize: 13,
              cursor: 'pointer',
              background: tab === 'capacidad' ? '#0c1d38' : 'transparent',
              color: tab === 'capacidad' ? '#ffffff' : '#50627a'
            }}
          >
            <Database size={15} /> Capacidad BD
          </button>
          <button
            type="button"
            onClick={() => setTab('rendiciones')}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
              padding: '10px 12px',
              borderRadius: 9,
              border: 'none',
              fontWeight: 700,
              fontSize: 13,
              cursor: 'pointer',
              background: tab === 'rendiciones' ? '#0c1d38' : 'transparent',
              color: tab === 'rendiciones' ? '#ffffff' : '#50627a'
            }}
          >
            <FileText size={15} /> Rendiciones{Array.isArray(lista) ? ` (${lista.length})` : ''}
          </button>
        </div>

        {error && (
          <section className="ra-card ra-status" style={{ marginBottom: 14 }}>
            <p className="ra-error">{error}</p>
            <button type="button" className="ra-btn" onClick={loadAll} disabled={!online}>
              Reintentar
            </button>
          </section>
        )}

        {!error && loading && !cap && (
          <section className="ra-center ra-inline-loading">
            <span className="ra-spinner" />
            <p className="ra-muted">Consultando servidor…</p>
          </section>
        )}

        {/* TAB 1: CAPACIDAD BD & STORAGE */}
        {!error && tab === 'capacidad' && cap && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {/* PostgreSQL */}
            <section className="ra-card" style={{ padding: 16 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Database size={18} color="#0c1d38" />
                  <strong style={{ fontSize: 14 }}>Base de Datos (PostgreSQL)</strong>
                </div>
                <span
                  style={{
                    fontSize: 13,
                    fontWeight: 800,
                    color: barColor(cap.db_pct)
                  }}
                >
                  {cap.db_pct}%
                </span>
              </div>
              <div
                style={{
                  height: 10,
                  borderRadius: 999,
                  background: '#e5ecf4',
                  overflow: 'hidden',
                  marginBottom: 8
                }}
              >
                <div
                  style={{
                    height: '100%',
                    width: `${Math.min(100, Math.max(2, Number(cap.db_pct || 0)))}%`,
                    background: barColor(cap.db_pct),
                    borderRadius: 999,
                    transition: 'width 0.3s ease'
                  }}
                />
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: '#50627a' }}>
                <span>
                  Usado: <strong style={{ color: '#0c1d38' }}>{formatBytes(cap.db_bytes)}</strong>
                </span>
                <span>Límite Free: {formatBytes(cap.db_limit_bytes)}</span>
              </div>
              <div style={{ fontSize: 11, color: '#66788e', marginTop: 4 }}>
                Disponible: {formatBytes(Math.max(0, Number(cap.db_limit_bytes) - Number(cap.db_bytes)))}
              </div>
            </section>

            {/* Storage */}
            <section className="ra-card" style={{ padding: 16 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <HardDrive size={18} color="#0c1d38" />
                  <strong style={{ fontSize: 14 }}>Storage (Archivos y fotos)</strong>
                </div>
                <span
                  style={{
                    fontSize: 13,
                    fontWeight: 800,
                    color: barColor(cap.storage_pct)
                  }}
                >
                  {cap.storage_pct}%
                </span>
              </div>
              <div
                style={{
                  height: 10,
                  borderRadius: 999,
                  background: '#e5ecf4',
                  overflow: 'hidden',
                  marginBottom: 8
                }}
              >
                <div
                  style={{
                    height: '100%',
                    width: `${Math.min(100, Math.max(2, Number(cap.storage_pct || 0)))}%`,
                    background: barColor(cap.storage_pct),
                    borderRadius: 999,
                    transition: 'width 0.3s ease'
                  }}
                />
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: '#50627a' }}>
                <span>
                  Total: <strong style={{ color: '#0c1d38' }}>{formatBytes(cap.storage_bytes)}</strong> ({cap.storage_files} arch.)
                </span>
                <span>Límite Free: {formatBytes(cap.storage_limit_bytes)}</span>
              </div>
              <div style={{ fontSize: 11, color: '#66788e', marginTop: 4 }}>
                Evidencias rendiciones: <strong>{formatBytes(cap.rendiciones_storage_bytes)}</strong> ({cap.rendiciones_storage_files} fotos)
              </div>
            </section>

            {/* KPIs Rendiciones */}
            <section
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(3, 1fr)',
                gap: 8
              }}
            >
              <div className="ra-card" style={{ padding: 12, textAlign: 'center' }}>
                <div style={{ fontSize: 20, fontWeight: 800, color: '#0c1d38' }}>
                  {cap.total_rendiciones}
                </div>
                <div style={{ fontSize: 11, color: '#66788e', marginTop: 2 }}>Rendiciones</div>
              </div>
              <div className="ra-card" style={{ padding: 12, textAlign: 'center' }}>
                <div style={{ fontSize: 20, fontWeight: 800, color: '#0c1d38' }}>
                  {cap.total_items}
                </div>
                <div style={{ fontSize: 11, color: '#66788e', marginTop: 2 }}>Ítems gasto</div>
              </div>
              <div className="ra-card" style={{ padding: 12, textAlign: 'center' }}>
                <div style={{ fontSize: 20, fontWeight: 800, color: '#0c1d38' }}>
                  {cap.total_fotos}
                </div>
                <div style={{ fontSize: 11, color: '#66788e', marginTop: 2 }}>Fotos</div>
              </div>
            </section>

            {/* Top tablas */}
            <section className="ra-card" style={{ padding: 16 }}>
              <strong style={{ display: 'block', fontSize: 13, marginBottom: 10 }}>
                Tablas con mayor consumo en BD
              </strong>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {(cap.top_tablas || []).map((t) => {
                  const widthPct = Math.max(4, Math.round((Number(t.bytes || 0) / maxTableBytes) * 100));
                  return (
                    <div key={t.tabla}>
                      <div
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          fontSize: 12,
                          marginBottom: 4
                        }}
                      >
                        <span style={{ fontWeight: 600, color: '#0c1d38', wordBreak: 'break-all' }}>
                          {t.tabla}
                        </span>
                        <span style={{ color: '#50627a', whiteSpace: 'nowrap', marginLeft: 8 }}>
                          {formatBytes(t.bytes)} · {Number(t.filas || 0).toLocaleString('es-CL')} filas
                        </span>
                      </div>
                      <div style={{ height: 5, borderRadius: 999, background: '#edf2f7', overflow: 'hidden' }}>
                        <div
                          style={{
                            height: '100%',
                            width: `${widthPct}%`,
                            background: '#3b82f6',
                            borderRadius: 999
                          }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
              {cap.consultado_en && (
                <div style={{ fontSize: 11, color: '#8c9bae', marginTop: 12, textAlign: 'right' }}>
                  Actualizado: {new Date(cap.consultado_en).toLocaleTimeString('es-CL')}
                </div>
              )}
            </section>
          </div>
        )}

        {/* TAB 2: TODAS LAS RENDICIONES */}
        {!error && tab === 'rendiciones' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ position: 'relative' }}>
              <Search
                size={16}
                color="#66788e"
                style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)' }}
              />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Buscar folio, técnico, usuario o ticket…"
                style={{
                  width: '100%',
                  padding: '11px 12px 11px 36px',
                  borderRadius: 12,
                  border: '1px solid #d5dfea',
                  background: '#ffffff',
                  fontSize: 14,
                  color: '#0c1d38',
                  outline: 'none'
                }}
              />
            </div>

            {filtered.length === 0 ? (
              <section className="ra-card ra-empty">
                <FileText size={30} />
                <h2>Sin resultados</h2>
                <p className="ra-muted">No hay rendiciones que coincidan con el filtro.</p>
              </section>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {filtered.map((r) => {
                  const usuarioLabel =
                    r.solicitante_tecnico_nombre ||
                    r.creado_por_nombre ||
                    r.responsable_nombre ||
                    r.tecnico ||
                    'Sin usuario';
                  return (
                    <article
                      key={r.id}
                      className="ra-card"
                      style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 8 }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                        <strong style={{ fontSize: 14, color: '#0c1d38' }}>{r.folio_texto}</strong>
                        <span
                          className={`ra-badge ${r.cabecera_completa ? 'ra-badge-ok' : 'ra-badge-pending'}`}
                        >
                          {r.estado}
                        </span>
                      </div>

                      <div style={{ fontSize: 13, color: '#334155', fontWeight: 600 }}>
                        {usuarioLabel}
                        {r.creado_por_correo && (
                          <span style={{ fontWeight: 400, color: '#64748b', fontSize: 12 }}>
                            {' '}· {r.creado_por_correo}
                          </span>
                        )}
                      </div>

                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 13 }}>
                        <span style={{ color: '#64748b' }}>
                          {new Date(`${r.fecha_rendicion}T12:00:00`).toLocaleDateString('es-CL')}
                        </span>
                        <strong style={{ fontSize: 15, color: '#0c1d38' }}>{money(r.total)}</strong>
                      </div>

                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, fontSize: 12, color: '#64748b' }}>
                        <span>{r.items} gasto(s)</span>
                        <span>·</span>
                        <span>
                          {r.fotos} foto(s)
                          {Number(r.fotos_bytes || 0) > 0 ? ` (${formatBytes(r.fotos_bytes)})` : ''}
                        </span>
                        {r.ticket_numero && (
                          <>
                            <span>·</span>
                            <span style={{ color: '#3730a3', fontWeight: 700 }}>{r.ticket_numero}</span>
                          </>
                        )}
                      </div>

                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginTop: 4 }}>
                        <button
                          type="button"
                          onClick={() => onOpenDetalle(r.id)}
                          disabled={!online}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: 6,
                            padding: '9px 10px',
                            borderRadius: 10,
                            border: '1px solid #d5dfea',
                            background: '#f8fafc',
                            color: '#0c1d38',
                            fontWeight: 700,
                            fontSize: 13,
                            cursor: 'pointer'
                          }}
                        >
                          <Eye size={15} /> Ver detalle
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmTarget(r)}
                          disabled={!online || deletingId === r.id}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: 6,
                            padding: '9px 10px',
                            borderRadius: 10,
                            border: '1px solid #fecaca',
                            background: '#fef2f2',
                            color: '#dc2626',
                            fontWeight: 700,
                            fontSize: 13,
                            cursor: 'pointer'
                          }}
                        >
                          <Trash2 size={15} /> Eliminar
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </main>

      {/* Modal de confirmación de eliminación */}
      {confirmTarget && (
        <div
          role="dialog"
          aria-modal="true"
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 1000,
            background: 'rgba(9, 21, 41, 0.65)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 16
          }}
        >
          <div
            className="ra-card"
            style={{
              width: '100%',
              maxWidth: 380,
              padding: 18,
              display: 'flex',
              flexDirection: 'column',
              gap: 12
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong style={{ fontSize: 16, color: '#dc2626' }}>Eliminar rendición</strong>
              <button
                type="button"
                onClick={() => !deletingId && setConfirmTarget(null)}
                style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: '#64748b' }}
                aria-label="Cerrar"
              >
                <X size={18} />
              </button>
            </div>
            <p style={{ margin: 0, fontSize: 13, color: '#334155', lineHeight: 1.45 }}>
              ¿Eliminar definitivamente <strong>{confirmTarget.folio_texto}</strong> de{' '}
              <strong>
                {confirmTarget.solicitante_tecnico_nombre ||
                  confirmTarget.creado_por_nombre ||
                  confirmTarget.responsable_nombre ||
                  'este usuario'}
              </strong>{' '}
              por <strong>{money(confirmTarget.total)}</strong>?
            </p>
            <p style={{ margin: 0, fontSize: 12, color: '#64748b' }}>
              Se borrarán sus {confirmTarget.items} ítem(s), {confirmTarget.fotos} foto(s) en Storage y
              vínculos de ticket. Esta acción no se puede deshacer.
            </p>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginTop: 4 }}>
              <button
                type="button"
                className="ra-btn ra-btn-ghost"
                onClick={() => setConfirmTarget(null)}
                disabled={Boolean(deletingId)}
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleDelete}
                disabled={Boolean(deletingId)}
                style={{
                  border: 'none',
                  borderRadius: 12,
                  padding: '12px 14px',
                  background: '#dc2626',
                  color: '#ffffff',
                  fontWeight: 700,
                  fontSize: 14,
                  cursor: 'pointer'
                }}
              >
                {deletingId ? 'Eliminando…' : 'Eliminar'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
