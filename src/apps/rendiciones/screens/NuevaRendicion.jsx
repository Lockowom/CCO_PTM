import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Camera, Plus, Trash2, UploadCloud } from 'lucide-react';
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
  const [items, setItems] = useState(() => [emptyRendicionItem()]);
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);

  const catalogs = context.catalogs || { categorias: [], subcategorias: [], relaciones: [] };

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

  // Limpiar ObjectURLs de previsualización al desmontar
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
      toast.success('Foto lista para subir.');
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

    const found = validateRendicion({
      solicitante_tecnico_id: context.tecnico?.id || '',
      items: normalizedItems.map(({ photos: _p, ...rest }) => rest)
    });
    setErrors(found);
    if (Object.keys(found).length) {
      toast.error('Revisa los campos marcados antes de enviar.');
      return;
    }

    setBusy(true);
    try {
      const { report, failed } = await enviarRendicion({ items: normalizedItems });
      if (failed) {
        toast.warning(`Rendición ${report.folio} creada, pero ${failed} foto(s) fallaron.`);
      } else {
        toast.success(`Rendición ${report.folio} enviada.`);
      }
      onCreated(report.id);
    } catch (e) {
      toast.error(friendlyError(e));
    } finally {
      setBusy(false);
    }
  };

  const fieldError = (key) =>
    errors[key] ? <small className="ra-field-error">{errors[key]}</small> : null;

  return (
    <main className="ra-shell">
      <header className="ra-header">
        <button type="button" className="ra-icon-btn" onClick={onBack} aria-label="Volver">
          <ArrowLeft size={20} />
        </button>
        <div>
          <h1>Nueva rendición</h1>
          <p className="ra-muted">Técnico: {context.tecnico?.nombre}</p>
        </div>
        <span className="ra-count-pill">{items.length}/15</span>
      </header>

      <form className="ra-form" onSubmit={submit} noValidate>
        {items.map((item, index) => (
          <article className="ra-card ra-expense" key={item.client_id}>
            <div className="ra-expense-head">
              <h2>Gasto {index + 1}</h2>
              {items.length > 1 && (
                <button
                  type="button"
                  className="ra-icon-btn ra-icon-danger"
                  onClick={() => removeItem(index)}
                  aria-label="Eliminar gasto"
                >
                  <Trash2 size={17} />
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
                  placeholder="Ej.: Combustible traslado visita técnica"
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
                <Camera size={18} />
                <span>
                  Tomar o adjuntar comprobante ({item.photos.length}/3)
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

        {items.length < 15 && (
          <button
            type="button"
            className="ra-btn ra-btn-secondary"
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
            {busy ? (
              'Enviando…'
            ) : (
              <>
                <UploadCloud size={18} /> Enviar rendición
              </>
            )}
          </button>
        </footer>
      </form>
    </main>
  );
}
