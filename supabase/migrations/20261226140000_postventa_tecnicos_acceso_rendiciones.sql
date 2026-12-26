-- Postventa → Técnicos: gestión de cuentas CCO + acceso automático a APK Rendiciones
--   1. Agrega columnas de estado de usuario y credencial inicial en tms_postventa_tecnicos.
--   2. Permite marcar "Necesita usuario" (notifica al usuario ADMIN al instante) o "No necesita".
--   3. Permite al ADMIN crear o vincular el usuario CCO (correo + contraseña) directamente
--      desde Postventa → Técnicos, otorgando automáticamente el rol `rendiciones_apk`
--      y dejando visibles las credenciales para que Postventa se las envíe al técnico.

begin;

-- 1) Columnas en tms_postventa_tecnicos
alter table public.tms_postventa_tecnicos
  add column if not exists estado_usuario text not null default 'SIN_DEFINIR',
  add column if not exists credencial_password_inicial text,
  add column if not exists usuario_solicitado_at timestamptz,
  add column if not exists usuario_solicitado_por text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'tms_postventa_tecnicos_estado_usuario_check'
  ) then
    alter table public.tms_postventa_tecnicos
      add constraint tms_postventa_tecnicos_estado_usuario_check
      check (estado_usuario in ('SIN_DEFINIR', 'SOLICITADO', 'CON_USUARIO', 'NO_NECESITA'));
  end if;
end $$;

-- Backfill de registros existentes
update public.tms_postventa_tecnicos
set estado_usuario = 'CON_USUARIO'
where usuario_id is not null
  and estado_usuario <> 'CON_USUARIO';

update public.tms_postventa_tecnicos
set estado_usuario = 'NO_NECESITA'
where usuario_id is null
  and lower(btrim(coalesce(nombre, ''))) = 'sin asignar'
  and estado_usuario = 'SIN_DEFINIR';

-- Asegurar rol rendiciones_apk a todos los técnicos activos ya vinculados
do $$
declare r record;
begin
  for r in
    select distinct usuario_id
    from public.tms_postventa_tecnicos
    where activo is true and usuario_id is not null
  loop
    perform public._rendicion_apk_otorgar_rol(r.usuario_id);
  end loop;
end $$;

-- 2) Actualizar trigger de auto-vinculación para sincronizar estado_usuario = 'CON_USUARIO'
create or replace function public._trg_tecnico_auto_apk_before()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare v_uid uuid;
begin
  if new.usuario_id is null and new.activo is true and lower(btrim(coalesce(new.nombre, ''))) <> 'sin asignar' then
    select min(u.id::text)::uuid into v_uid
    from public.tms_usuarios u
    where u.activo is true
      and lower(btrim(u.nombre)) = lower(btrim(new.nombre))
    having count(*) = 1;
    if v_uid is not null and not exists (
      select 1 from public.tms_postventa_tecnicos t
      where t.usuario_id = v_uid and t.id is distinct from new.id
    ) then
      new.usuario_id := v_uid;
    end if;
  end if;

  if new.usuario_id is not null then
    new.estado_usuario := 'CON_USUARIO';
  elsif lower(btrim(coalesce(new.nombre, ''))) = 'sin asignar' then
    new.estado_usuario := 'NO_NECESITA';
  end if;

  return new;
end $$;
revoke all on function public._trg_tecnico_auto_apk_before() from public, anon, authenticated;

-- 3) Helper interno: notificar a ADMIN cuando un técnico necesita usuario CCO / Rendiciones
create or replace function public._notificar_admin_solicitud_tecnico(
  p_tecnico_id uuid,
  p_nombre text,
  p_solicitado_por text
)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid;
  v_titulo text;
  v_mensaje text;
  v_payload jsonb;
begin
  v_titulo := 'Solicitud de usuario técnico · ' || coalesce(nullif(btrim(p_nombre), ''), 'Técnico');
  v_mensaje := coalesce(nullif(btrim(p_solicitado_por), ''), 'Postventa')
    || ' solicitó crear correo y contraseña CCO / App Rendiciones para el técnico '
    || coalesce(nullif(btrim(p_nombre), ''), 'nuevo') || '.';
  v_payload := jsonb_build_object(
    'tipo', 'SOLICITUD_USUARIO_TECNICO',
    'tecnico_id', p_tecnico_id,
    'tecnico_nombre', p_nombre,
    'solicitado_por', p_solicitado_por,
    'route', '/postventa/tickets?tab=tecnicos'
  );

  begin
    insert into public.tms_notificaciones (tipo, titulo, mensaje, destinatario_rol, payload, origen)
    values ('SOLICITUD_USUARIO_TECNICO', v_titulo, v_mensaje, 'ADMIN', v_payload, 'POSTVENTA');
  exception when others then
    null;
  end;

  for v_uid in
    select u.id
    from public.tms_usuarios u
    where u.activo is true
      and (
        lower(coalesce(u.email, '')) = 'admin@sistema.com'
        or upper(coalesce(u.rol, '')) = 'ADMIN'
      )
  loop
    begin
      insert into public.notificacion (canal, destinatario_id, titulo, mensaje, payload)
      values ('in-app', v_uid, v_titulo, v_mensaje, v_payload);
    exception when others then
      null;
    end;
  end loop;
end $$;
revoke all on function public._notificar_admin_solicitud_tecnico(uuid, text, text) from public, anon, authenticated;

-- 4) Helper interno: avisar al solicitante cuando Admin deja listas las credenciales
create or replace function public._notificar_solicitante_usuario_tecnico(
  p_tecnico_id uuid,
  p_nombre text,
  p_email text,
  p_solicitado_por text
)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid;
  v_titulo text;
  v_mensaje text;
  v_payload jsonb;
begin
  if nullif(btrim(coalesce(p_solicitado_por, '')), '') is null then
    return;
  end if;

  v_titulo := 'Usuario técnico listo · ' || coalesce(nullif(btrim(p_nombre), ''), 'Técnico');
  v_mensaje := 'Ya están disponibles el correo (' || coalesce(p_email, '')
    || ') y la contraseña para ' || coalesce(nullif(btrim(p_nombre), ''), 'el técnico')
    || ' en Postventa → Técnicos (acceso a App Rendiciones habilitado).';
  v_payload := jsonb_build_object(
    'tipo', 'USUARIO_TECNICO_LISTO',
    'tecnico_id', p_tecnico_id,
    'tecnico_nombre', p_nombre,
    'tecnico_email', p_email,
    'route', '/postventa/tickets?tab=tecnicos'
  );

  for v_uid in
    select u.id
    from public.tms_usuarios u
    where u.activo is true
      and (
        lower(btrim(coalesce(u.email, ''))) = lower(btrim(p_solicitado_por))
        or lower(btrim(coalesce(u.nombre, ''))) = lower(btrim(p_solicitado_por))
      )
  loop
    begin
      insert into public.notificacion (canal, destinatario_id, titulo, mensaje, payload)
      values ('in-app', v_uid, v_titulo, v_mensaje, v_payload);
    exception when others then
      null;
    end;
  end loop;
end $$;
revoke all on function public._notificar_solicitante_usuario_tecnico(uuid, text, text, text) from public, anon, authenticated;

-- 5) Reemplazar guardar_pv_tecnico con soporte opcional de p_estado_usuario
drop function if exists public.guardar_pv_tecnico(uuid, text, boolean, integer);

create or replace function public.guardar_pv_tecnico(
  p_id uuid,
  p_nombre text,
  p_activo boolean default true,
  p_orden integer default 0,
  p_estado_usuario text default null
)
returns public.tms_postventa_tecnicos
language plpgsql security definer set search_path to 'public'
as $$
declare
  r public.tms_postventa_tecnicos;
  v_actor text;
  v_estado text;
begin
  perform public._pv_assert(true);
  if coalesce(btrim(p_nombre), '') = '' then
    raise exception 'El nombre es obligatorio';
  end if;

  v_estado := nullif(upper(btrim(coalesce(p_estado_usuario, ''))), '');
  if v_estado is not null and v_estado not in ('SIN_DEFINIR', 'SOLICITADO', 'CON_USUARIO', 'NO_NECESITA') then
    raise exception 'Estado de usuario inválido: %', v_estado;
  end if;

  select coalesce(nullif(btrim(u.nombre), ''), u.email, 'Postventa')
  into v_actor
  from public.tms_usuarios u
  where u.auth_uid = auth.uid()
  limit 1;
  v_actor := coalesce(v_actor, 'Postventa');

  if p_id is null then
    insert into public.tms_postventa_tecnicos (
      nombre,
      activo,
      orden,
      estado_usuario,
      usuario_solicitado_at,
      usuario_solicitado_por
    )
    values (
      btrim(p_nombre),
      p_activo,
      p_orden,
      coalesce(v_estado, 'SIN_DEFINIR'),
      case when v_estado = 'SOLICITADO' then now() else null end,
      case when v_estado = 'SOLICITADO' then v_actor else null end
    )
    returning * into r;

    -- Si se pidió usuario y no se auto-vinculó a un usuario CCO existente, notificar a Admin
    if r.usuario_id is null and r.estado_usuario = 'SOLICITADO' then
      perform public._notificar_admin_solicitud_tecnico(r.id, r.nombre, v_actor);
    end if;
  else
    update public.tms_postventa_tecnicos
    set nombre = btrim(p_nombre),
        activo = p_activo,
        orden = p_orden,
        estado_usuario = case
          when usuario_id is not null then 'CON_USUARIO'
          when v_estado is not null then v_estado
          else estado_usuario
        end
    where id = p_id
    returning * into r;

    if r.id is null then
      raise exception 'Técnico inexistente';
    end if;
  end if;

  return r;
end $$;

revoke execute on function public.guardar_pv_tecnico(uuid, text, boolean, integer, text) from public, anon;
grant execute on function public.guardar_pv_tecnico(uuid, text, boolean, integer, text) to authenticated, service_role;

-- 6) RPC para marcar "Necesita usuario" (notifica a Admin) o "No necesita"
create or replace function public.pv_tecnico_marcar_estado_usuario(
  p_tecnico_id uuid,
  p_estado text
)
returns public.tms_postventa_tecnicos
language plpgsql security definer set search_path to 'public'
as $$
declare
  r public.tms_postventa_tecnicos;
  v_estado text := upper(btrim(coalesce(p_estado, '')));
  v_actor text;
begin
  perform public._pv_assert(true);

  if v_estado not in ('SOLICITADO', 'NO_NECESITA') then
    raise exception 'Estado inválido (usa SOLICITADO o NO_NECESITA)';
  end if;

  select coalesce(nullif(btrim(u.nombre), ''), u.email, 'Postventa')
  into v_actor
  from public.tms_usuarios u
  where u.auth_uid = auth.uid()
  limit 1;
  v_actor := coalesce(v_actor, 'Postventa');

  select * into r from public.tms_postventa_tecnicos where id = p_tecnico_id;
  if r.id is null then
    raise exception 'Técnico inexistente';
  end if;
  if r.usuario_id is not null then
    raise exception 'Este técnico ya tiene usuario CCO vinculado';
  end if;

  update public.tms_postventa_tecnicos
  set estado_usuario = v_estado,
      usuario_solicitado_at = case when v_estado = 'SOLICITADO' then now() else usuario_solicitado_at end,
      usuario_solicitado_por = case when v_estado = 'SOLICITADO' then v_actor else usuario_solicitado_por end
  where id = p_tecnico_id
  returning * into r;

  if v_estado = 'SOLICITADO' then
    perform public._notificar_admin_solicitud_tecnico(r.id, r.nombre, v_actor);
  end if;

  return r;
end $$;

revoke execute on function public.pv_tecnico_marcar_estado_usuario(uuid, text) from public, anon;
grant execute on function public.pv_tecnico_marcar_estado_usuario(uuid, text) to authenticated, service_role;

-- 7) RPC exclusiva de ADMIN: crear o vincular usuario CCO + contraseña + acceso Rendiciones
create or replace function public.pv_tecnico_crear_o_vincular_usuario(
  p_tecnico_id uuid,
  p_email text,
  p_password text,
  p_rol text default 'OPERADOR'
)
returns jsonb
language plpgsql security definer set search_path to 'public'
as $$
declare
  v_tec public.tms_postventa_tecnicos;
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_pass text := nullif(btrim(coalesce(p_password, '')), '');
  v_rol text := coalesce(nullif(btrim(coalesce(p_rol, '')), ''), 'OPERADOR');
  v_uid uuid;
  v_auth uuid;
  v_legacy text;
  v_creado boolean := false;
begin
  if not private.is_admin() then
    raise exception 'Solo administradores pueden crear o asignar credenciales de técnicos';
  end if;

  select * into v_tec from public.tms_postventa_tecnicos where id = p_tecnico_id;
  if v_tec.id is null then
    raise exception 'Técnico no encontrado';
  end if;

  if v_email = '' or position('@' in v_email) = 0 then
    raise exception 'Ingresa un correo válido';
  end if;

  -- Caso A: el técnico ya tiene usuario vinculado -> actualizar clave (y correo si cambió)
  if v_tec.usuario_id is not null then
    v_uid := v_tec.usuario_id;
    select auth_uid into v_auth from public.tms_usuarios where id = v_uid;

    if v_pass is not null then
      if length(v_pass) < 6 then
        raise exception 'La contraseña debe tener al menos 6 caracteres';
      end if;
      if v_auth is not null then
        perform private.update_auth_password(v_auth, v_pass);
      end if;
    end if;

    update public.tms_usuarios
    set email = v_email,
        activo = true
    where id = v_uid;

    update public.tms_postventa_tecnicos
    set estado_usuario = 'CON_USUARIO',
        credencial_password_inicial = coalesce(v_pass, credencial_password_inicial)
    where id = v_tec.id;

    perform public._rendicion_apk_otorgar_rol(v_uid);
  else
    -- Caso B: buscar si ya existe un usuario CCO con ese correo
    select id, auth_uid into v_uid, v_auth
    from public.tms_usuarios
    where lower(btrim(email)) = v_email
    limit 1;

    if v_uid is not null then
      -- Verificar que no esté vinculado a otro técnico
      if exists (
        select 1 from public.tms_postventa_tecnicos
        where usuario_id = v_uid and id <> v_tec.id
      ) then
        raise exception 'Ese correo ya está vinculado a otro técnico';
      end if;

      if v_pass is not null then
        if length(v_pass) < 6 then
          raise exception 'La contraseña debe tener al menos 6 caracteres';
        end if;
        if v_auth is not null then
          perform private.update_auth_password(v_auth, v_pass);
        end if;
      end if;

      update public.tms_usuarios set activo = true where id = v_uid;
    else
      -- Crear nueva cuenta auth + tms_usuarios en la misma transacción
      if v_pass is null or length(v_pass) < 6 then
        raise exception 'La contraseña es obligatoria (mínimo 6 caracteres)';
      end if;

      v_auth := private.create_auth_user(v_email, v_pass);
      v_legacy := 'USR-' || to_char(now(), 'YYYYMMDDHH24MISS') || '-' || upper(substr(md5(random()::text), 1, 6));

      insert into public.tms_usuarios (id_usuario, nombre, email, auth_uid, rol, activo, es_admin_delegado)
      values (v_legacy, v_tec.nombre, v_email, v_auth, v_rol, true, false)
      returning id into v_uid;
      v_creado := true;
    end if;

    update public.tms_postventa_tecnicos
    set usuario_id = v_uid,
        estado_usuario = 'CON_USUARIO',
        credencial_password_inicial = coalesce(v_pass, credencial_password_inicial)
    where id = v_tec.id;

    perform public._rendicion_apk_otorgar_rol(v_uid);
  end if;

  -- Avisar al solicitante que ya puede enviarle el correo y contraseña al técnico
  perform public._notificar_solicitante_usuario_tecnico(
    v_tec.id,
    v_tec.nombre,
    v_email,
    v_tec.usuario_solicitado_por
  );

  return jsonb_build_object(
    'ok', true,
    'tecnico_id', v_tec.id,
    'usuario_id', v_uid,
    'email', v_email,
    'creado', v_creado
  );
exception
  when unique_violation then
    raise exception 'Ya existe un usuario con ese correo';
end $$;

revoke execute on function public.pv_tecnico_crear_o_vincular_usuario(uuid, text, text, text) from public, anon;
grant execute on function public.pv_tecnico_crear_o_vincular_usuario(uuid, text, text, text) to authenticated, service_role;

-- 8) RPC de lectura enriquecida para la pestaña Postventa → Técnicos
create or replace function public.listar_pv_tecnicos_detalle()
returns table (
  id uuid,
  nombre text,
  activo boolean,
  orden integer,
  created_at timestamptz,
  usuario_id uuid,
  estado_usuario text,
  credencial_password_inicial text,
  usuario_solicitado_at timestamptz,
  usuario_solicitado_por text,
  usuario_email text,
  usuario_rol text,
  usuario_activo boolean,
  tiene_acceso_rendiciones boolean
)
language plpgsql security definer set search_path to 'public'
as $$
begin
  perform public._pv_assert(true);

  return query
  select
    t.id,
    t.nombre,
    t.activo,
    t.orden,
    t.created_at,
    t.usuario_id,
    t.estado_usuario,
    t.credencial_password_inicial,
    t.usuario_solicitado_at,
    t.usuario_solicitado_por,
    u.email::text as usuario_email,
    u.rol::text as usuario_rol,
    u.activo as usuario_activo,
    (
      u.id is not null
      and u.activo is true
      and (
        upper(coalesce(u.rol, '')) = 'ADMIN'
        or exists (
          select 1
          from iam.assignments a
          join iam.roles r on r.id = a.role_id
          where a.principal_type = 'user'::iam.principal_type
            and a.principal_id = u.auth_uid
            and r.codigo = 'rendiciones_apk'
            and r.activo is true
        )
      )
    ) as tiene_acceso_rendiciones
  from public.tms_postventa_tecnicos t
  left join public.tms_usuarios u on u.id = t.usuario_id
  order by
    case t.estado_usuario
      when 'SOLICITADO' then 0
      when 'CON_USUARIO' then 1
      when 'SIN_DEFINIR' then 2
      else 3
    end,
    t.orden,
    t.nombre;
end $$;

revoke execute on function public.listar_pv_tecnicos_detalle() from public, anon;
grant execute on function public.listar_pv_tecnicos_detalle() to authenticated, service_role;

commit;
