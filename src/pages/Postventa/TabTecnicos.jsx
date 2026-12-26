import React, { useMemo, useState } from 'react';
import {
  BellRing,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Mail,
  Plus,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  UserX,
  X
} from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '../../context/AuthContext';
import {
  useCrearUsuarioTecnico,
  useEliminarTecnico,
  useGuardarTecnico,
  useMarcarEstadoUsuarioTecnico,
  useTecnicosDetalle
} from '../../services/postventaService';

function sugerirCorreo(nombre) {
  const clean = String(nombre || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z\s]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (clean.length === 0) return '';
  if (clean.length === 1) return `${clean[0]}@ptm.cl`;
  return `${clean[0][0]}${clean[clean.length - 1]}@ptm.cl`;
}

function generarClaveTecnico() {
  const num = Math.floor(1000 + Math.random() * 9000);
  const letras = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const a = letras[Math.floor(Math.random() * letras.length)];
  const b = letras[Math.floor(Math.random() * letras.length)];
  return `Ptm${a}${b}${num}`;
}

function fmtFechaCorta(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('es-CL', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
  });
}

export default function TabTecnicos() {
  const { user } = useAuth();
  const isAdmin = user?.rol === 'ADMIN' || Boolean(user?.es_admin_delegado);

  const { data: tecnicos = [], isLoading, refetch, isFetching } = useTecnicosDetalle();
  const guardar = useGuardarTecnico();
  const eliminar = useEliminarTecnico();
  const marcarEstado = useMarcarEstadoUsuarioTecnico();
  const crearUsuario = useCrearUsuarioTecnico();

  // Formulario de alta
  const [nuevoNombre, setNuevoNombre] = useState('');
  const [nuevoEstadoUsuario, setNuevoEstadoUsuario] = useState('SOLICITADO');

  // Visibilidad de contraseñas por técnico
  const [visiblePass, setVisiblePass] = useState({});
  const [copiedId, setCopiedId] = useState(null);

  // Modal Admin para crear / actualizar credenciales
  const [modalTec, setModalTec] = useState(null);
  const [credEmail, setCredEmail] = useState('');
  const [credPass, setCredPass] = useState('');
  const [credRol, setCredRol] = useState('OPERADOR');
  const [showModalPass, setShowModalPass] = useState(true);

  const stats = useMemo(() => {
    const reales = tecnicos.filter(
      (t) => String(t.nombre || '').trim().toLowerCase() !== 'sin asignar'
    );
    return {
      total: reales.length,
      conUsuario: reales.filter((t) => t.estado_usuario === 'CON_USUARIO').length,
      solicitados: reales.filter((t) => t.estado_usuario === 'SOLICITADO').length,
      sinAcceso: reales.filter(
        (t) => t.estado_usuario === 'NO_NECESITA' || t.estado_usuario === 'SIN_DEFINIR'
      ).length
    };
  }, [tecnicos]);

  const agregar = async () => {
    const nombre = nuevoNombre.trim();
    if (!nombre) return;
    try {
      const creado = await guardar.mutateAsync({
        nombre,
        orden: tecnicos.length + 1,
        estado_usuario: nuevoEstadoUsuario
      });
      setNuevoNombre('');
      if (creado?.usuario_id) {
        toast.success(`Técnico "${nombre}" agregado y vinculado automáticamente a su usuario CCO`);
      } else if (nuevoEstadoUsuario === 'SOLICITADO') {
        toast.success(`Técnico "${nombre}" agregado · Se notificó a Admin para crear su usuario`);
      } else {
        toast.success(`Técnico "${nombre}" agregado (sin necesidad de usuario)`);
      }
    } catch (e) {
      toast.error(e.message || 'Error al agregar técnico');
    }
  };

  const toggleActivo = async (t) => {
    try {
      await guardar.mutateAsync({
        id: t.id,
        nombre: t.nombre,
        activo: !t.activo,
        orden: t.orden
      });
      toast.success(t.activo ? 'Técnico desactivado' : 'Técnico activado');
    } catch (e) {
      toast.error(e.message || 'Error al actualizar estado');
    }
  };

  const borrar = async (t) => {
    if (!confirm(`¿Eliminar técnico "${t.nombre}"?`)) return;
    try {
      await eliminar.mutateAsync({ id: t.id });
      toast.success('Técnico eliminado');
    } catch (e) {
      toast.error(e.message || 'Error al eliminar técnico');
    }
  };

  const solicitarUsuario = async (t) => {
    try {
      await marcarEstado.mutateAsync({ tecnicoId: t.id, estado: 'SOLICITADO' });
      toast.success(`Solicitud enviada a Admin para crear usuario a ${t.nombre}`);
    } catch (e) {
      toast.error(e.message || 'No se pudo enviar la solicitud');
    }
  };

  const marcarNoNecesita = async (t) => {
    try {
      await marcarEstado.mutateAsync({ tecnicoId: t.id, estado: 'NO_NECESITA' });
      toast.success(`${t.nombre} marcado como "No necesita usuario"`);
    } catch (e) {
      toast.error(e.message || 'No se pudo actualizar');
    }
  };

  const abrirModalCredenciales = (t) => {
    setModalTec(t);
    setCredEmail(t.usuario_email || sugerirCorreo(t.nombre));
    setCredPass(t.credencial_password_inicial || generarClaveTecnico());
    setCredRol(t.usuario_rol || 'OPERADOR');
    setShowModalPass(true);
  };

  const guardarCredenciales = async (e) => {
    e.preventDefault();
    if (!modalTec) return;
    try {
      await crearUsuario.mutateAsync({
        tecnicoId: modalTec.id,
        email: credEmail.trim(),
        password: credPass.trim(),
        rol: credRol
      });
      toast.success(
        `Credenciales listas para ${modalTec.nombre} · Acceso a App Rendiciones habilitado`
      );
      setModalTec(null);
    } catch (err) {
      toast.error(err.message || 'No se pudo crear/vincular el usuario');
    }
  };

  const copiarCredenciales = async (t) => {
    const lineas = [
      `Hola ${t.nombre}, estos son tus accesos para CCO / App de Rendiciones:`,
      `• Correo: ${t.usuario_email || '—'}`,
      t.credencial_password_inicial
        ? `• Contraseña: ${t.credencial_password_inicial}`
        : `• Contraseña: (la misma de tu cuenta CCO)`
    ];
    try {
      await navigator.clipboard.writeText(lineas.join('\n'));
      setCopiedId(t.id);
      toast.success('Credenciales copiadas para enviar al técnico');
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      toast.error('No se pudo copiar al portapapeles');
    }
  };

  return (
    <div className="space-y-4 max-w-4xl">
      {/* Cabecera + resumen */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xs">
          <div className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
            Técnicos
          </div>
          <div className="mt-1 flex items-center justify-between">
            <span className="text-2xl font-black text-slate-900">{stats.total}</span>
            <Users size={18} className="text-slate-400" />
          </div>
        </div>

        <div className="rounded-2xl border border-emerald-200/80 bg-emerald-50/50 p-3.5 shadow-xs">
          <div className="text-[10px] font-extrabold uppercase tracking-wider text-emerald-700">
            Con App Rendiciones
          </div>
          <div className="mt-1 flex items-center justify-between">
            <span className="text-2xl font-black text-emerald-800">{stats.conUsuario}</span>
            <Smartphone size={18} className="text-emerald-600" />
          </div>
        </div>

        <div
          className={`rounded-2xl border p-3.5 shadow-xs ${
            stats.solicitados > 0
              ? 'border-orange-300 bg-orange-50/80'
              : 'border-slate-200 bg-white'
          }`}
        >
          <div
            className={`text-[10px] font-extrabold uppercase tracking-wider ${
              stats.solicitados > 0 ? 'text-orange-700' : 'text-slate-400'
            }`}
          >
            Pendientes de usuario
          </div>
          <div className="mt-1 flex items-center justify-between">
            <span
              className={`text-2xl font-black ${
                stats.solicitados > 0 ? 'text-orange-700' : 'text-slate-700'
              }`}
            >
              {stats.solicitados}
            </span>
            <BellRing
              size={18}
              className={stats.solicitados > 0 ? 'text-orange-600 animate-pulse' : 'text-slate-300'}
            />
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xs">
          <div className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
            Sin usuario / No req.
          </div>
          <div className="mt-1 flex items-center justify-between">
            <span className="text-2xl font-black text-slate-700">{stats.sinAcceso}</span>
            <UserX size={18} className="text-slate-400" />
          </div>
        </div>
      </div>

      {/* Alta rápida de nuevo técnico */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 sm:p-5 space-y-3.5">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div>
            <h2 className="text-base font-black text-slate-900 flex items-center gap-2">
              <UserPlus size={18} className="text-orange-600" /> Agregar Técnico
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Si el técnico ya existe en CCO se vincula automáticamente a Rendiciones. Si es nuevo,
              marca si necesita usuario para notificar a Admin.
            </p>
          </div>
          <button
            type="button"
            onClick={() => refetch()}
            disabled={isFetching}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
          >
            <RefreshCw size={13} className={isFetching ? 'animate-spin' : ''} />
            Actualizar
          </button>
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5">
          <input
            value={nuevoNombre}
            onChange={(e) => setNuevoNombre(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && agregar()}
            placeholder="Nombre del técnico (ej. Juan Pérez)"
            className="flex-1 px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-semibold focus:border-orange-400 focus:ring-2 focus:ring-orange-100 outline-none"
          />
          <button
            type="button"
            onClick={agregar}
            disabled={guardar.isPending || !nuevoNombre.trim()}
            className="px-4 py-2.5 rounded-xl bg-orange-600 text-white font-black text-sm hover:bg-orange-700 disabled:opacity-40 flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
          >
            {guardar.isPending ? <Loader2 size={15} className="animate-spin" /> : <Plus size={15} />}
            Agregar técnico
          </button>
        </div>

        {/* Selector: Necesita usuario vs No necesita */}
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-400">
            Acceso App Rendiciones:
          </span>
          <button
            type="button"
            onClick={() => setNuevoEstadoUsuario('SOLICITADO')}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition-all cursor-pointer ${
              nuevoEstadoUsuario === 'SOLICITADO'
                ? 'border-orange-500 bg-orange-50 text-orange-700 ring-1 ring-orange-200'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
            }`}
          >
            <BellRing size={13} />
            Necesita usuario (notificar a Admin)
          </button>
          <button
            type="button"
            onClick={() => setNuevoEstadoUsuario('NO_NECESITA')}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition-all cursor-pointer ${
              nuevoEstadoUsuario === 'NO_NECESITA'
                ? 'border-slate-700 bg-slate-800 text-white'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
            }`}
          >
            <UserX size={13} />
            No necesita usuario
          </button>
        </div>
      </div>

      {/* Listado de técnicos y estado de acceso */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
          <h3 className="text-sm font-black text-slate-800 flex items-center gap-2">
            <ShieldCheck size={16} className="text-orange-600" />
            Directorio de Técnicos y Accesos CCO / Rendiciones
          </h3>
          {isAdmin && (
            <span className="text-[11px] font-bold text-orange-700 bg-orange-50 border border-orange-200 px-2.5 py-0.5 rounded-full">
              Modo Admin · Puedes crear usuarios aquí
            </span>
          )}
        </div>

        {isLoading ? (
          <div className="p-8 text-center text-slate-400 text-sm flex items-center justify-center gap-2">
            <Loader2 size={16} className="animate-spin" /> Cargando técnicos…
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {tecnicos.map((t) => {
              const esSistema = String(t.nombre || '').trim().toLowerCase() === 'sin asignar';
              const passVisible = Boolean(visiblePass[t.id]);
              const estado = t.estado_usuario || 'SIN_DEFINIR';

              return (
                <div
                  key={t.id}
                  className={`p-4 sm:px-5 transition-colors ${
                    estado === 'SOLICITADO' ? 'bg-orange-50/40' : 'hover:bg-slate-50/60'
                  }`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    {/* Columna izquierda: Nombre + estado acceso + credenciales */}
                    <div className="min-w-0 flex-1 space-y-2">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span
                          className={`text-[15px] font-black ${
                            t.activo ? 'text-slate-900' : 'text-slate-400 line-through'
                          }`}
                        >
                          {t.nombre}
                        </span>

                        {/* Badge principal de estado */}
                        {estado === 'CON_USUARIO' && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700">
                            <CheckCircle2 size={12} />
                            {t.tiene_acceso_rendiciones
                              ? 'Acceso Rendiciones activo'
                              : 'Usuario CCO vinculado'}
                          </span>
                        )}

                        {estado === 'SOLICITADO' && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-orange-100 border border-orange-300 px-2.5 py-0.5 text-[11px] font-extrabold text-orange-800">
                            <BellRing size={12} />
                            Pendiente de usuario · Admin notificado
                          </span>
                        )}

                        {estado === 'NO_NECESITA' && !esSistema && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 border border-slate-200 px-2.5 py-0.5 text-[11px] font-bold text-slate-500">
                            <UserX size={12} />
                            No necesita usuario
                          </span>
                        )}

                        {estado === 'SIN_DEFINIR' && !esSistema && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 border border-amber-200 px-2.5 py-0.5 text-[11px] font-bold text-amber-700">
                            Sin usuario CCO
                          </span>
                        )}
                      </div>

                      {/* Detalle cuando YA tiene usuario CCO */}
                      {estado === 'CON_USUARIO' && (
                        <div className="rounded-xl border border-slate-200/90 bg-slate-50/80 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                          <div className="space-y-1 text-xs min-w-0">
                            <div className="flex items-center gap-1.5 text-slate-700">
                              <Mail size={13} className="text-slate-400 shrink-0" />
                              <span className="font-bold text-slate-500">Correo:</span>
                              <span className="font-black text-slate-900 select-all truncate">
                                {t.usuario_email || '—'}
                              </span>
                            </div>
                            <div className="flex items-center gap-1.5 text-slate-700">
                              <KeyRound size={13} className="text-slate-400 shrink-0" />
                              <span className="font-bold text-slate-500">Contraseña:</span>
                              {t.credencial_password_inicial ? (
                                <>
                                  <span className="font-mono font-bold text-slate-900 select-all">
                                    {passVisible ? t.credencial_password_inicial : '••••••••'}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setVisiblePass((prev) => ({ ...prev, [t.id]: !prev[t.id] }))
                                    }
                                    className="p-1 rounded-md text-slate-500 hover:bg-slate-200/70 cursor-pointer"
                                    title={passVisible ? 'Ocultar contraseña' : 'Ver contraseña'}
                                  >
                                    {passVisible ? <EyeOff size={13} /> : <Eye size={13} />}
                                  </button>
                                </>
                              ) : (
                                <span className="text-slate-500 italic">
                                  Definida en CCO
                                  {isAdmin ? ' (puedes registrarla/actualizarla aquí)' : ''}
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 flex-wrap shrink-0">
                            <button
                              type="button"
                              onClick={() => copiarCredenciales(t)}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-bold text-slate-700 hover:border-orange-300 hover:text-orange-700 cursor-pointer"
                            >
                              {copiedId === t.id ? (
                                <Check size={12} className="text-emerald-600" />
                              ) : (
                                <Copy size={12} />
                              )}
                              {copiedId === t.id ? 'Copiado' : 'Copiar acceso'}
                            </button>
                            {isAdmin && (
                              <button
                                type="button"
                                onClick={() => abrirModalCredenciales(t)}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-orange-200 bg-orange-50 px-2.5 py-1.5 text-[11px] font-bold text-orange-700 hover:bg-orange-100 cursor-pointer"
                              >
                                <KeyRound size={12} />
                                {t.credencial_password_inicial ? 'Cambiar clave' : 'Definir clave'}
                              </button>
                            )}
                          </div>
                        </div>
                      )}

                      {/* Detalle cuando está SOLICITADO */}
                      {estado === 'SOLICITADO' && (
                        <div className="flex flex-wrap items-center gap-2 text-xs text-orange-800">
                          <span>
                            Solicitado
                            {t.usuario_solicitado_por ? ` por ${t.usuario_solicitado_por}` : ''}
                            {t.usuario_solicitado_at
                              ? ` · ${fmtFechaCorta(t.usuario_solicitado_at)}`
                              : ''}
                          </span>
                          <div className="flex items-center gap-1.5 flex-wrap">
                            {isAdmin ? (
                              <button
                                type="button"
                                onClick={() => abrirModalCredenciales(t)}
                                className="inline-flex items-center gap-1.5 rounded-lg bg-orange-600 hover:bg-orange-700 px-3 py-1.5 text-xs font-black text-white shadow-xs cursor-pointer"
                              >
                                <UserCheck size={13} />
                                Crear usuario y contraseña
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => solicitarUsuario(t)}
                                disabled={marcarEstado.isPending}
                                className="inline-flex items-center gap-1 rounded-lg border border-orange-300 bg-white px-2.5 py-1 text-[11px] font-bold text-orange-700 hover:bg-orange-50 cursor-pointer"
                              >
                                <BellRing size={12} />
                                Reenviar aviso a Admin
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => marcarNoNecesita(t)}
                              disabled={marcarEstado.isPending}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
                            >
                              No necesita
                            </button>
                          </div>
                        </div>
                      )}

                      {/* Acciones cuando está SIN_DEFINIR */}
                      {estado === 'SIN_DEFINIR' && !esSistema && (
                        <div className="flex items-center gap-2 flex-wrap pt-0.5">
                          <button
                            type="button"
                            onClick={() => solicitarUsuario(t)}
                            disabled={marcarEstado.isPending}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-orange-600 hover:bg-orange-700 px-3 py-1.5 text-[11px] font-black text-white shadow-xs cursor-pointer"
                          >
                            <BellRing size={12} />
                            Necesita usuario (notificar Admin)
                          </button>
                          <button
                            type="button"
                            onClick={() => marcarNoNecesita(t)}
                            disabled={marcarEstado.isPending}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 px-3 py-1.5 text-[11px] font-bold text-slate-600 cursor-pointer"
                          >
                            <UserX size={12} />
                            No necesita
                          </button>
                          {isAdmin && (
                            <button
                              type="button"
                              onClick={() => abrirModalCredenciales(t)}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 px-3 py-1.5 text-[11px] font-bold text-emerald-700 cursor-pointer"
                            >
                              <UserPlus size={12} />
                              Crear usuario ahora
                            </button>
                          )}
                        </div>
                      )}

                      {/* Acción opcional cuando está NO_NECESITA */}
                      {estado === 'NO_NECESITA' && !esSistema && (
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => solicitarUsuario(t)}
                            disabled={marcarEstado.isPending}
                            className="inline-flex items-center gap-1 text-[11px] font-bold text-orange-600 hover:text-orange-700 hover:underline cursor-pointer"
                          >
                            <BellRing size={11} />
                            Solicitar usuario CCO / Rendiciones
                          </button>
                          {isAdmin && (
                            <button
                              type="button"
                              onClick={() => abrirModalCredenciales(t)}
                              className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 hover:underline cursor-pointer"
                            >
                              · Crear usuario
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Columna derecha: Activo/Inactivo + Eliminar */}
                    {!esSistema && (
                      <div className="flex items-center gap-2 shrink-0 self-start">
                        <button
                          type="button"
                          onClick={() => toggleActivo(t)}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border cursor-pointer ${
                            t.activo
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : 'bg-slate-100 text-slate-500 border-slate-200'
                          }`}
                        >
                          {t.activo ? 'Activo' : 'Inactivo'}
                        </button>
                        <button
                          type="button"
                          onClick={() => borrar(t)}
                          className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 cursor-pointer"
                          title="Eliminar técnico"
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}

            {tecnicos.length === 0 && (
              <p className="text-slate-400 text-sm p-6 text-center">Sin técnicos registrados</p>
            )}
          </div>
        )}
      </div>

      {/* Modal Admin: Crear o actualizar credenciales CCO + Rendiciones */}
      {modalTec && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-white border border-slate-200 shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h3 className="text-base font-black text-slate-900 flex items-center gap-2">
                  <KeyRound size={17} className="text-orange-600" />
                  {modalTec.usuario_id ? 'Actualizar acceso CCO' : 'Crear usuario CCO / Rendiciones'}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Técnico: <strong className="text-slate-800">{modalTec.nombre}</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalTec(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={guardarCredenciales} className="p-5 space-y-4">
              <div>
                <label className="block text-[11px] font-extrabold uppercase tracking-wider text-slate-500 mb-1">
                  Correo CCO *
                </label>
                <input
                  type="email"
                  required
                  value={credEmail}
                  onChange={(e) => setCredEmail(e.target.value)}
                  placeholder="ejemplo@ptm.cl"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-semibold focus:border-orange-400 focus:ring-2 focus:ring-orange-100 outline-none"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
                    Contraseña *
                  </label>
                  <button
                    type="button"
                    onClick={() => setCredPass(generarClaveTecnico())}
                    className="text-[11px] font-bold text-orange-600 hover:text-orange-700 cursor-pointer"
                  >
                    Generar automática
                  </button>
                </div>
                <div className="relative">
                  <input
                    type={showModalPass ? 'text' : 'password'}
                    required={!modalTec.usuario_id}
                    minLength={6}
                    value={credPass}
                    onChange={(e) => setCredPass(e.target.value)}
                    placeholder="Mínimo 6 caracteres"
                    className="w-full px-3.5 pr-10 py-2.5 rounded-xl border border-slate-200 text-sm font-mono font-bold focus:border-orange-400 focus:ring-2 focus:ring-orange-100 outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowModalPass((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    {showModalPass ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                </div>
              </div>

              {!modalTec.usuario_id && (
                <div>
                  <label className="block text-[11px] font-extrabold uppercase tracking-wider text-slate-500 mb-1">
                    Rol base en CCO
                  </label>
                  <select
                    value={credRol}
                    onChange={(e) => setCredRol(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-semibold bg-white outline-none"
                  >
                    <option value="OPERADOR">OPERADOR (recomendado para técnicos)</option>
                    <option value="POSTVENTA">POSTVENTA</option>
                    <option value="SUPERVISOR">SUPERVISOR</option>
                  </select>
                </div>
              )}

              <div className="rounded-xl bg-emerald-50 border border-emerald-200/80 p-3 text-xs text-emerald-800 space-y-1">
                <p className="font-bold flex items-center gap-1.5">
                  <Smartphone size={13} /> Acceso automático a la App de Rendiciones
                </p>
                <p className="text-[11px] text-emerald-700">
                  Al guardar, se creará/vinculará el usuario en CCO, se le asignará el rol de App
                  Rendiciones y las credenciales quedarán visibles aquí para enviárselas al técnico.
                </p>
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setModalTec(null)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={crearUsuario.isPending}
                  className="px-4 py-2 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-xs font-black flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                >
                  {crearUsuario.isPending ? (
                    <Loader2 size={14} className="animate-spin" />
                  ) : (
                    <CheckCircle2 size={14} />
                  )}
                  Guardar y habilitar acceso
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
