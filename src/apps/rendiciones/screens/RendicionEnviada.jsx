import { Eye, List } from 'lucide-react';

const money = (value) => `$ ${Number(value || 0).toLocaleString('es-CL')}`;

export default function RendicionEnviada({ report, failed, onNew, onView, onList }) {
  return (
    <>
      <header className="ra-navy-header">
        <div className="ra-navy-header-inner">
          <div className="ra-brand-badge" aria-hidden="true">
            ✓
          </div>
          <div className="ra-navy-titles">
            <h1>CCO Rendiciones</h1>
            <p>Sesión iniciada</p>
          </div>
        </div>
      </header>
      <main className="ra-sent-page">
        <section className="ra-sent-card">
          <div className="ra-sent-circle" aria-hidden="true">
            ✓
          </div>
          <h2>Rendición enviada</h2>
          <p>Tu información se registró en CCO.</p>
          <div className="ra-folio-box">
            <small>Folio</small>
            <strong>{report.folio}</strong>
            {report.total != null && <div className="ra-folio-total">Total: {money(report.total)}</div>}
          </div>
          {failed > 0 && (
            <p className="ra-error">
              {failed} fotografía(s) no pudieron subirse. Puedes revisar el detalle.
            </p>
          )}
          <div className="ra-sent-actions">
            <button type="button" className="ra-btn ra-btn-full" onClick={onNew}>
              Nueva rendición
            </button>
            <button type="button" className="ra-btn ra-btn-secondary ra-btn-full" onClick={onView}>
              <Eye size={17} /> Ver detalle
            </button>
            <button type="button" className="ra-btn ra-btn-ghost ra-btn-full" onClick={onList}>
              <List size={17} /> Mis rendiciones
            </button>
          </div>
        </section>
      </main>
    </>
  );
}
