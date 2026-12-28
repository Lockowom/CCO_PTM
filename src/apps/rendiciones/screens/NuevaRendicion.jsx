import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, FolderOpen, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { optimizePhoto } from '../../../services/rendicionesService';
import {
  cleanHumanText,
  emptyRendicionItem,
  TIPOS_DOCUMENTO,
  validateRendicion
} from '../../../lib/rendicionValidation';
import {
  agregarGastosRendicion,
  enviarRendicion,
  friendlyError
} from '../rendicionesAppService';

const money = (value) => `$ ${Number(value || 0).toLocaleString('es-CL')}`;

export default function NuevaRendicion({
  context,
  online,
  onBack,
  onCreated,
  appendTarget = null,
  openRendiciones = [],
  onOpenExisting,
  onAppended
}) {
  const isAppend = Boolean(appendTarget?.id);
  const [selectedTecnicoId, setSelectedTecnicoId] = useState(() => context.tecnico?.id || '');
  const [selectedTicketId, setSelectedTicketId] = useState('');
  const [items, setItems] = useState(() => [emptyRendicionItem()]);
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);

  const tickets = useMemo(() => (Array.isArray(context.tickets) ? context.tickets : []), [context.tickets]);
  const catalogs = context.catalogs || {
    tecnicos: [],
    categorias: [],
    subcategorias: [],
    relaciones: []
  };

  const existingOpenForTicket = useMemo(() => {
    if (isAppend || !selectedTicketId) return null;
    return (openRendiciones || []).find(
      (r) => r.estado === 'Abierta' && r.ticket_id === selectedTicketId
    );
  }, [isAppend, openRendiciones, selectedTicketId]);

  const subcategories = useMemo(() => {
    const byCode = Object.fromEntries((catalogs.subcategorias || []).map((s) => [s.codigo, s]));
    return (catalogs.relaciones || []).reduce((acc, rel) => {
      (acc[rel.categoria_codigo] ||= []).push(byCode[rel.subcategoria_codigo]);
      return acc;
    }, {});
  }, [catalogs]);

  const total = useMemo(
    () => items.reduce((acc, item) => acc + (Number(item.monto) > 0 ? Number(item.monto) : 0), 0),
    [items]
  );

  const previewUrls = useMemo(
    () =>
      items.map((item) =>
        (item.photos || []).map((photo) =>
          typeof URL?.createObjectURL === 'function' ? URL.createObjectURL(photo) : ''
        )
      ),
    [items]
  );
  useEffect(() => {
    return () => {
      if (typeof URL?.revokeObjectURL !== 'function') return;
      previewUrls.forEach((group) => group.forEach((url) => url && URL.revokeObjectURL(url)));
    };
  }, [previewUrls]);

  const setItem = (index, field, value) =>
    setItems((current) =>
      current.map((item, i) =>
        i === index
          ? {
              ...item,
              [field]: value,
              ...(field === 'categoria_codigo' ? { subcategoria_codigo: '' } : {})
            }
          : item
      )
    );

  const removeItem = (index) => setItems((current) => current.filter((_, i) => i !== index));

  const addPhotos = async (index, files) => {
    const currentCount = items.reduce((acc, item) => acc + item.photos.length, 0);
    const available = Math.min(3 - items[index].photos.length, 40 - currentCount);
    if (available <= 0) return toast.error('Máximo 3 fotos por gasto y 40 por rendición.');
    try {
      const optimized = [];
      for (const file of [...files].slice(0, available)) {
        optimized.push(await optimizePhoto(file));
      }
      setItem(index, 'photos', [...items[index].photos, ...optimized]);
      toast.success('Fotografía lista para subir.');
    } catch (e) {
      toast.error(e.message || 'No se pudo procesar la foto.');
    }
  };

  const runSubmit = async ({ mantenerAbierta = false } = {}) => {
    if (!online) return toast.error('Necesitas internet para enviar la rendición.');
    if (!context.envios_habilitados)
      return toast.error('Los envíos desde la APK están deshabilitados.');

    const normalizedItems = items.map((item) => ({
      ...item,
      descripcion: cleanHumanText(item.descripcion),
      numero_documento: cleanHumanText(item.numero_documento),
      monto: Number(item.monto)
    }));

    const tecnicoId = isAppend
      ? appendTarget.solicitante_tecnico_id || context.tecnico?.id || 'append'
      : context.tecnico?.id || selectedTecnicoId;

    const found = validateRendicion({
      solicitante_tecnico_id: tecnicoId,
      items: normalizedItems.map(({ photos: _p, ...rest }) => rest)
    });
    if (isAppend) delete found.solicitante_tecnico_id;
    setErrors(found);
    if (Object.keys(found).length) {
      toast.error('Revisa los campos marcados antes de enviar.');
      return;
    }

    setBusy(true);
    try {
      if (isAppend) {
        const result = await agregarGastosRendicion(appendTarget.id, normalizedItems);
        if (result.failed > 0) {
          toast.warning(
            `Gastos agregados a ${appendTarget.folio_texto}, pero ${result.failed} foto(s) no se pudieron subir.`
          );
        } else {
          toast.success(`Gastos agregados a ${appendTarget.folio_texto}.`);
        }
        onAppended?.(result);
      } else {
        const result = await enviarRendicion({
          solicitante_tecnico_id: tecnicoId,
          ...(selectedTicketId ? { ticket_id: selectedTicketId } : {}),
          ...(mantenerAbierta ? { mantener_abierta: true } : {}),
          items: normalizedItems
        });
        onCreated(result);
      }
    } catch (e) {
      toast.error(friendlyError(e));
    } finally {
      setBusy(false);
    }
  };

  const submit = (event) => {
    event.preventDefault();
    runSubmit({ mantenerAbierta: false });
  };

  const fieldError = (key) =>
    errors[key] ? <small className="ra-field-error">{errors[key]}</small> : null;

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
            <h1>CCO Rendiciones</h1>
            <p>{isAppend ? `Continuando ${appendTarget.folio_texto}` : 'Sesión iniciada'}</p>
          </div>
        </div>
      </header>

      <main className="ra-shell">
        <div className="ra-page-intro">
          <div>
            <h2>{isAppend ? `Agregar gastos · ${appendTarget.folio_texto}` : 'Nueva rendición'}</h2>
            <p>
              {isAppend
                ? 'Se sumarán al mismo folio abierto sin crear una rendición nueva'
                : 'Registra tus gastos y comprobantes'}
            </p>
          </div>
          <span className="ra-count-pill">{items.length}/15</span>
        </div>

        <form className="ra-form" onSubmit={submit} noValidate>
          {isAppend ? (
            <section
              className="ra-card"
              style={{ borderColor: '#f36b10', background: '#fffaf5' }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <div>
                  <small className="ra-muted">Rendición abierta en curso</small>
                  <div style={{ fontWeight: 800, fontSize: 16, color: '#0c1d38' }}>
                    {appendTarget.folio_texto}
                  </div>
                </div>
                <span
                  className="ra-badge"
                  style={{ background: '#ffedd5', color: '#c2410c', fontWeight: 800 }}
                >
                  Abierta
                </span>
              </div>
              <p className="ra-muted" style={{ marginTop: 6 }}>
                Acumulado actual: <strong>{money(appendTarget.total)}</strong> · Cuando termines la actividad podrás finalizarla desde el detalle.
              </p>
            </section>
          ) : (
            <section className="ra-card">
              <h3 className="ra-step-title">
                <span className="ra-step-num">01</span> Datos del técnico
              </h3>
              <p className="ra-step-sub">Responsable y visita asociada</p>
              {context.puede_elegir_tecnico ? (
                <label>
                  <span>Técnico Postventa *</span>
                  <select
                    value={selectedTecnicoId}
                    onChange={(e) => setSelectedTecnicoId(e.target.value)}
                  >
                    <option value="">Selecciona un técnico…</option>
                    {(catalogs.tecnicos || []).map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.nombre}
                      </option>
                    ))}
                  </select>
                  {fieldError('solicitante_tecnico_id')}
                </label>
              ) : (
                <div className="ra-readonly-box">
                  <span>{context.tecnico?.nombre || context.usuario?.nombre}</span>
                  <span className="ra-readonly-tag">Cuenta CCO</span>
                </div>
              )}

              {tickets.length > 0 && (
                <label style={{ marginTop: 12, display: 'block' }}>
                  <span>Ticket / Visita Postventa (opcional)</span>
                  <select
                    value={selectedTicketId}
                    onChange={(e) => setSelectedTicketId(e.target.value)}
                  >
                    <option value="">Sin ticket asociado</option>
                    {tickets.map((tk) => {
                      const fecha = tk.fecha_programada
                        ? ` · ${new Date(`${tk.fecha_programada}T12:00:00`).toLocaleDateString('es-CL')}${tk.hora_programada ? ` ${tk.hora_programada}` : ''}`
                        : '';
                      return (
                        <option key={tk.id} value={tk.id}>
                          {tk.numero} · {tk.cliente}
                          {fecha}
                        </option>
                      );
                    })}
                  </select>
                </label>
              )}

              {existingOpenForTicket && (
                <div
                  role="alert"
                  style={{
                    marginTop: 12,
                    padding: '12px 13px',
                    borderRadius: 12,
                    background: '#fff7ed',
                    border: '1px solid #fdba74',
                    color: '#9a3412',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                    fontSize: 13
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700 }}>
                    <FolderOpen size={16} />
                    <span>
                      Ya tienes una rendición abierta ({existingOpenForTicket.folio_texto}) para este ticket.
                    </span>
                  </div>
                  <p style={{ margin: 0, fontSize: 12.5, color: '#7c2d12' }}>
                    Agrega los nuevos gastos ahí para mantener toda la actividad en un solo folio.
                  </p>
                  {onOpenExisting && (
                    <button
                      type="button"
                      className="ra-btn"
                      style={{ padding: '9px 14px', fontSize: 13.5 }}
                      onClick={() => onOpenExisting(existingOpenForTicket.id)}
                    >
                      Continuar {existingOpenForTicket.folio_texto} →
                    </button>
                  )}
                </div>
              )}
            </section>
          )}

          <section className="ra-card">
            <h3 className="ra-step-title">
              <span className="ra-step-num">{isAppend ? '01' : '02'}</span> {isAppend ? 'Nuevos gastos' : 'Gastos'}
            </h3>
            <p className="ra-step-sub">Descripción · Fecha · Monto</p>

            {items.map((item, index) => (
              <article
                className="ra-expense"
                key={item.client_id}
                style={
                  index > 0
                    ? { marginTop: 16, paddingTop: 16, borderTop: '1px solid var(--ra-line)' }
                    : undefined
                }
              >
                <div className="ra-expense-head">
                  <h3>Gasto {index + 1}</h3>
                  {items.length > 1 && (
                    <button
                      type="button"
                      className="ra-icon-btn ra-icon-danger"
                      onClick={() => removeItem(index)}
                      aria-label="Eliminar gasto"
                    >
                      <Trash2 size={16} />
                    </button>
                  )}
                </div>

                <div className="ra-grid">
                  <label>
                    <span>Fecha *</span>
                    <input
                      type="date"
                      max={new Date().toLocaleDateString('en-CA')}
                      value={item.fecha}
                      onChange={(e) => setItem(index, 'fecha', e.target.value)}
                    />
                    {fieldError(`items.${index}.fecha`)}
                  </label>

                  <label>
                    <span>Monto *</span>
                    <input
                      type="number"
                      min="1"
                      max="999999999"
                      step="1"
                      inputMode="numeric"
                      placeholder="$ 0"
                      value={item.monto}
                      onChange={(e) => setItem(index, 'monto', e.target.value)}
                    />
                    {fieldError(`items.${index}.monto`)}
                  </label>

                  <label>
                    <span>Categoría *</span>
                    <select
                      value={item.categoria_codigo}
                      onChange={(e) => setItem(index, 'categoria_codigo', e.target.value)}
                    >
                      <option value="">Seleccionar…</option>
                      {(catalogs.categorias || []).map((cat) => (
                        <option key={cat.codigo} value={cat.codigo}>
                          {cat.nombre}
                        </option>
                      ))}
                    </select>
                    {fieldError(`items.${index}.categoria_codigo`)}
                  </label>

                  <label>
                    <span>Subcategoría *</span>
                    <select
                      disabled={!item.categoria_codigo}
                      value={item.subcategoria_codigo}
                      onChange={(e) => setItem(index, 'subcategoria_codigo', e.target.value)}
                    >
                      <option value="">Seleccionar…</option>
                      {(subcategories[item.categoria_codigo] || []).filter(Boolean).map((sub) => (
                        <option key={sub.codigo} value={sub.codigo}>
                          {sub.nombre}
                        </option>
                      ))}
                    </select>
                    {fieldError(`items.${index}.subcategoria_codigo`)}
                  </label>

                  <label className="ra-full">
                    <span>Descripción *</span>
                    <textarea
                      rows={2}
                      maxLength={800}
                      placeholder="Ingresa el detalle del gasto"
                      value={item.descripcion}
                      onChange={(e) => setItem(index, 'descripcion', e.target.value)}
                    />
                    {fieldError(`items.${index}.descripcion`)}
                  </label>

                  <label>
                    <span>Documento *</span>
                    <select
                      value={item.tipo_documento}
                      onChange={(e) => setItem(index, 'tipo_documento', e.target.value)}
                    >
                      <option value="">Seleccionar…</option>
                      {TIPOS_DOCUMENTO.map((type) => (
                        <option key={type}>{type}</option>
                      ))}
                    </select>
                    {fieldError(`items.${index}.tipo_documento`)}
                  </label>

                  <label>
                    <span>Nº documento</span>
                    <input
                      maxLength={80}
                      placeholder="Ej.: 195987"
                      value={item.numero_documento}
                      onChange={(e) => setItem(index, 'numero_documento', e.target.value)}
                    />
                    {fieldError(`items.${index}.numero_documento`)}
                  </label>

                  <label className="ra-photo-picker ra-full">
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      onChange={(e) => {
                        if (e.target.files?.length) addPhotos(index, e.target.files);
                        e.target.value = '';
                      }}
                    />
                    <span>
                      ＋ Adjuntar o tomar foto {item.photos.length > 0 ? `(${item.photos.length}/3)` : ''}
                    </span>
                  </label>

                  {item.photos.length > 0 && (
                    <div className="ra-previews ra-full">
                      {item.photos.map((photo, photoIndex) => (
                        <figure key={`${photo.name}-${photoIndex}`}>
                          <img src={previewUrls[index]?.[photoIndex]} alt="Comprobante" />
                          <button
                            type="button"
                            aria-label="Quitar foto"
                            onClick={() =>
                              setItem(
                                index,
                                'photos',
                                item.photos.filter((_, i) => i !== photoIndex)
                              )
                            }
                          >
                            <Trash2 size={14} />
                          </button>
                        </figure>
                      ))}
                    </div>
                  )}
                </div>
              </article>
            ))}
          </section>

          {items.length < 15 && (
            <button
              type="button"
              className="ra-btn ra-btn-secondary ra-btn-full"
              onClick={() => setItems((current) => [...current, emptyRendicionItem()])}
            >
              <Plus size={18} /> Agregar otro gasto
            </button>
          )}

          {fieldError('items')}

          <footer className="ra-submit-bar" style={{ flexWrap: 'wrap' }}>
            <div>
              <small className="ra-muted">{isAppend ? 'A sumar' : 'Total'}</small>
              <strong>{money(total)}</strong>
            </div>
            {isAppend ? (
              <button
                type="submit"
                className="ra-btn"
                disabled={busy || !online || !context.envios_habilitados}
              >
                {busy ? 'Guardando…' : 'Agregar gastos'}
              </button>
            ) : (
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                <button
                  type="button"
                  className="ra-btn ra-btn-secondary"
                  style={{
                    padding: '11px 13px',
                    fontSize: 13.5,
                    borderColor: '#f36b10',
                    color: '#c2410c',
                    background: '#fff7ed'
                  }}
                  disabled={busy || !online || !context.envios_habilitados}
                  onClick={() => runSubmit({ mantenerAbierta: true })}
                >
                  {busy ? 'Guardando…' : 'Guardar abierta'}
                </button>
                <button
                  type="submit"
                  className="ra-btn"
                  style={{ padding: '11px 15px', fontSize: 14 }}
                  disabled={busy || !online || !context.envios_habilitados}
                >
                  {busy ? 'Enviando…' : 'Enviar rendición'}
                </button>
              </div>
            )}
          </footer>
        </form>
      </main>
    </>
  );
}
