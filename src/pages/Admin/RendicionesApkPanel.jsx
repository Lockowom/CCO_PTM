import { useCallback, useEffect, useState } from 'react';
import { Smartphone } from 'lucide-react';
import { toast } from 'sonner';
import { rendicionesAdmin } from '../../services/rendicionesService';

/**
 * Vincula cada técnico de Postventa a su usuario CCO para ingresar a la APK.
 * Si la migración aún no está aplicada en el entorno, se oculta sin romper la pantalla.
 */
export default function RendicionesApkPanel() {
  const [state, setState] = useState({ loading: true, unavailable: false, tecnicos: [], usuarios: [] });
  const [savingId, setSavingId] = useState(null);

  const load = useCallback(async () => {
    try {
      const data = await rendicionesAdmin.tecnicosApp();
      setState({
        loading: false,
        unavailable: false,
        tecnicos: data?.tecnicos || [],
        usuarios: data?.usuarios || []
      });
    } catch {
      setState({ loading: false, unavailable: true, tecnicos: [], usuarios: [] });
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (state.loading || state.unavailable) return null;

  const onChange = async (tecnicoId, usuarioId) => {
    setSavingId(tecnicoId);
    try {
      await rendicionesAdmin.vincularTecnico(tecnicoId, usuarioId || null);
      toast.success('Vínculo de técnico actualizado.');
      await load();
    } catch (error) {
      toast.error(error.message || 'No se pudo actualizar el vínculo.');
    } finally {
      setSavingId(null);
    }
  };

  return (
    <section className="ra-card" style={{ marginBottom: 16 }}>
      <div className="ra-title">
        <Smartphone />
        <div>
          <h2>APK Rendiciones · Vínculo técnico ↔ usuario CCO</h2>
          <p>
            Cada técnico necesita su usuario vinculado aquí y el permiso{' '}
            <code>use_rendiciones_app</code> para ingresar a la APK.
          </p>
        </div>
      </div>
      <div className="ra-table-wrap">
        <table>
          <thead>
            <tr>
              <th>Técnico Postventa</th>
              <th>Usuario CCO vinculado</th>
            </tr>
          </thead>
          <tbody>
            {state.tecnicos.map((tec) => (
              <tr key={tec.id}>
                <td>
                  <b>{tec.nombre}</b>
                  {!tec.activo && <small> (inactivo)</small>}
                </td>
                <td>
                  <select
                    aria-label={`Usuario CCO para ${tec.nombre}`}
                    disabled={savingId === tec.id}
                    value={tec.usuario_id || ''}
                    onChange={(e) => onChange(tec.id, e.target.value)}
                  >
                    <option value="">Sin vincular</option>
                    {state.usuarios.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.nombre} ({u.email})
                      </option>
                    ))}
                  </select>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
