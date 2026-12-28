import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, CheckCircle2, Eye, Plus, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { rendicionesApp, friendlyError } from '../rendicionesAppService';

const money = (value) => `$ ${Number(value || 0).toLocaleString('es-CL')}`;

export default function DetalleRendicion({ id, online, onBack, onAddMore }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [finalizing, setFinalizing] = useState(false);

  const load = useCallback(async () => {
    setError('');
    try {
      setData(await rendicionesApp.detalle(id));
    } catch (e) {
      setError(friendlyError(e));
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  const r = data?.rendicion;
  const isOpen = r?.estado === 'Abierta';

  const handleFinalize = async () => {
    if (!online) return toast.error('Necesitas internet para finalizar la rendición.');
    const ok = window.confirm(
      `¿Finalizar y enviar ${r.folio_texto}?\n\nUna vez finalizada se enviará a administración y no podrás agregar más gastos a este folio.`
    );
    if (!ok) return;
    setFinalizing(true);
    try {
      await rendicionesApp.finalizar(r.id);
      toast.success(`${r.folio_texto} finalizada y enviada a CCO.`);
      await load();
    } catch (e) {
      toast.error(friendlyError(e));
    } finally {
      setFinalizing(false);
    }
  };

  return (
    <>
      <header className="ra-navy-header">
        <div className="ra-navy-header-inner">
          <button type="button" className="ra-navy-btn" onClick={onBack} aria-label="Volver">
            <ArrowLeft size={19} />
          </button>
          <div className="ra-brand-badge" aria-hidden="true">
            ✓
          </div>
          <div className="ra-navy-titles">
            <h1>{r?.folio_texto || 'Detalle de rendición'}</h1>
            <p>{isOpen ? 'En curso · Abierta' : r?.estado || 'Cargando…'}</p>
          </div>
        </div>
      </header>

      <main className="ra-shell">
        {error && (
          <section className="ra-card ra-status">
            <p className="ra-error">{error}</p>
            <button type="button" className="ra-btn" onClick={load} disabled={!online}>
              Reintentar
            </button>
          </section>
        )}

        {!error && !data && (
          <section className="ra-center ra-inline-loading">
            <span className="ra-spinner" />
            <p className="ra-muted">Abriendo rendición…</p>
          </section>
        )}

        {r && (
          <>
            {isOpen ? (
              <div
                className="ra-card"
                style={{
                  borderColor: '#f36b10',
                  background: '#fffaf5',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 10
                }}
              >
                <div style={{ fontSize: 13.5, fontWeight: 700, color: '#9a3412' }}>
                  Rendición abierta en curso
                </div>
                <p style={{ margin: 0, fontSize: 12.5, color: '#7c2d12', lineHeight: 1.45 }}>
                  Puedes seguir agregando gastos y boletas durante toda la actividad bajo el mismo folio{' '}
                  <strong>{r.folio_texto}</strong>. Cuando termines, presiona{' '}
                  <strong>Finalizar y enviar</strong>.
                </p>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 2 }}>
                  {onAddMore && (
                    <button
                      type="button"
                      className="ra-btn"
                      style={{ flex: '1 1 160px', padding: '11px 14px', fontSize: 14 }}
                      disabled={!online || finalizing}
                      onClick={() => onAddMore(r)}
                    >
                      <Plus size={17} /> Agregar gastos
                    </button>
                  )}
                  <button
                    type="button"
                    className="ra-btn ra-btn-secondary"
                    style={{
                      flex: '1 1 160px',
                      padding: '11px 14px',
                      fontSize: 14,
                      borderColor: '#15803d',
                      color: '#166534',
                      background: '#f0fdf4'
                    }}
                    disabled={!online || finalizing}
                    onClick={handleFinalize}
                  >
                    <CheckCircle2 size={17} /> {finalizing ? 'Finalizando…' : 'Finalizar y enviar'}
                  </button>
                </div>
              </div>
            ) : (
              !r.cabecera_completa && (
                <div className="ra-banner-info">
                  <ShieldCheck size={18} />
                  <span>Detalle recibido. Oscar completará los datos administrativos en CCO.</span>
                </div>
              )
            )}

            <section className="ra-card ra-summary">
              <div>
                <small>Fecha</small>
                <strong>{new Date(`${r.fecha_rendicion}T12:00:00`).toLocaleDateString('es-CL')}</strong>
              </div>
              <div>
                <small>Total</small>
                <strong>{money(r.total)}</strong>
              </div>
              <div>
                <small>Técnico</small>
                <span>{r.solicitante_tecnico_nombre || r.tecnico || '—'}</span>
              </div>
              <div>
                <small>Centro de costo</small>
                <span>{r.centro_costo_nombre || 'Pendiente'}</span>
              </div>
            </section>

            <section className="ra-card">
              <h2 className="ra-section-title">Gastos ({data.items.length})</h2>
              <ul className="ra-items-list">
                {data.items.map((item) => (
                  <li key={item.id} className="ra-item-row">
                    <div className="ra-item-head">
                      <strong>
                        #{item.orden} · {item.categoria_nombre}
                      </strong>
                      <strong>{money(item.monto)}</strong>
                    </div>
                    <p>{item.descripcion}</p>
                    <small className="ra-muted">
                      {new Date(`${item.fecha}T12:00:00`).toLocaleDateString('es-CL')} ·{' '}
                      {item.subcategoria_nombre} · {item.tipo_documento}
                      {item.numero_documento ? ` Nº ${item.numero_documento}` : ''}
                    </small>
                  </li>
                ))}
              </ul>
            </section>

            {data.fotos.length > 0 && (
              <section className="ra-card">
                <h2 className="ra-section-title">Comprobantes ({data.fotos.length})</h2>
                <div className="ra-gallery">
                  {data.fotos.map((photo) => (
                    <a key={photo.id} href={photo.url} target="_blank" rel="noreferrer">
                      <img src={photo.url} alt="Comprobante" />
                      <span>
                        <Eye size={14} /> Ver
                      </span>
                    </a>
                  ))}
                </div>
              </section>
            )}
          </>
        )}
      </main>
    </>
  );
}
