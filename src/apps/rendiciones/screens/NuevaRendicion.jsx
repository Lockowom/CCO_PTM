import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { optimizePhoto } from '../../../services/rendicionesService';
import {
  cleanHumanText,
  emptyRendicionItem,
  TIPOS_DOCUMENTO,
  validateRendicion
} from '../../../lib/rendicionValidation';
import { enviarRendicion, friendlyError } from '../rendicionesAppService';

const money = (value) => `$ ${Number(value || 0).toLocaleString('es-CL')}`;

export default function NuevaRendicion({ context, online, onBack, onCreated }) {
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
    const available = Math.min(3 - items[index].photos.length, 10 - currentCount);
    if (available <= 0) return toast.error('Máximo 3 fotos por gasto y 10 por rendición.');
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

  const submit = async (event) => {
    event.preventDefault();
    if (!online) return toast.error('Necesitas internet para enviar la rendición.');
    if (!context.envios_habilitados)
      return toast.error('Los envíos desde la APK están deshabilitados.');

    const normalizedItems = items.map((item) => ({
      ...item,
      descripcion: cleanHumanText(item.descripcion),
      numero_documento: cleanHumanText(item.numero_documento),
      monto: Number(item.monto)
    }));

    const tecnicoId = context.tecnico?.id || selectedTecnicoId;
    const found = validateRendicion({
      solicitante_tecnico_id: tecnicoId,
      items: normalizedItems.map(({ photos: _p, ...rest }) => rest)
    });
    setErrors(found);
    if (Object.keys(found).length) {
      toast.error('Revisa los campos marcados antes de enviar.');
      return;
    }

    setBusy(true);
    try {
      const result = await enviarRendicion({
        solicitante_tecnico_id: tecnicoId,
        ...(selectedTicketId ? { ticket_id: selectedTicketId } : {}),
        items: normalizedItems
      });
      onCreated(result);
    } catch (e) {
      toast.error(friendlyError(e));
    } finally {
      setBusy(false);
    }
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
            <p>Sesión iniciada</p>
          </div>
        </div>
      </header>

      <main className="ra-shell">
        <div className="ra-page-intro">
          <div>
            <h2>Nueva rendición</h2>
            <p>Registra tus gastos y comprobantes</p>
          </div>
          <span className="ra-count-pill">{items.length}/15</span>
        </div>

        <form className="ra-form" onSubmit={submit} noValidate>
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
          </section>

          <section className="ra-card">
            <h3 className="ra-step-title">
              <span className="ra-step-num">02</span> Gastos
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
                      accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
                      capture="environment"
                      multiple
                      onChange={(e) => {
                        if (e.target.files?.length) addPhotos(index, e.target.files);
                        e.target.value = '';
                      }}
                    />
                    <span>
                      ＋ Adjuntar fotografía {item.photos.length > 0 ? `(${item.photos.length}/3)` : ''}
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

          <footer className="ra-submit-bar">
            <div>
              <small className="ra-muted">Total</small>
              <strong>{money(total)}</strong>
            </div>
            <button
              type="submit"
              className="ra-btn"
              disabled={busy || !online || !context.envios_habilitados}
            >
              {busy ? 'Enviando…' : 'Enviar rendición'}
            </button>
          </footer>
        </form>
      </main>
    </>
  );
}
