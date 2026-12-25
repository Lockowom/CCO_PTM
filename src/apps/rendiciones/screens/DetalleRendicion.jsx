import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, Eye, ShieldCheck } from 'lucide-react';
import { rendicionesApp, friendlyError } from '../rendicionesAppService';

const money = (value) => `$ ${Number(value || 0).toLocaleString('es-CL')}`;

export default function DetalleRendicion({ id, online, onBack }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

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
            <p>{r?.estado || 'Cargando…'}</p>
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
            {!r.cabecera_completa && (
              <div className="ra-banner-info">
                <ShieldCheck size={18} />
                <span>Detalle recibido. Oscar completará los datos administrativos en CCO.</span>
              </div>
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
