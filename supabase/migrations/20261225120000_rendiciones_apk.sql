-- APK "Rendiciones CCO": ingreso con usuario/clave de CCO.
--
-- Migración aditiva. No modifica el flujo público ni la Edge Function.
--   * Permiso use_rendiciones_app.
--   * tms_postventa_tecnicos.usuario_id: vínculo técnico ↔ usuario CCO.
--   * rendicion_public_links.es_app: enlace interno (sin token conocido) que
--     agrupa las rendiciones de la APK. Desactivarlo en Admin → Rendiciones
--     bloquea los envíos desde la APK (interruptor de emergencia).
--   * rendiciones.creado_por_usuario_id: autor autenticado.
--   * RPCs rendicion_app_* (security definer). La identidad sale siempre de
--     auth.uid(); el cliente nunca elige el técnico.
--   * Storage: el autor sube/lee solo evidencias de sus propias rendiciones.
--
-- La creación reutiliza crear_rendicion_publica para conservar exactamente las
-- mismas validaciones, folio y aviso a Oscar Leiva (trigger existente).

begin;

-- ---------------------------------------------------------------------------
-- 1. Permiso (otorgado automáticamente a ADMIN)
-- ---------------------------------------------------------------------------
insert into public.tms_permisos (id, nombre, modulo)
values ('use_rendiciones_app', 'Rendiciones - usar APK de rendiciones', 'Administracion')
on conflict (id) do update set nombre = excluded.nombre, modulo = excluded.modulo;

update public.tms_roles
set permisos_json = coalesce(permisos_json, '[]'::jsonb) || '["use_rendiciones_app"]'::jsonb
where id = 'ADMIN'
  and not (coalesce(permisos_json, '[]'::jsonb) @> '["use_rendiciones_app"]'::jsonb);

insert into iam.permissions (codigo, recurso, accion, descripcion, grupo, es_sistema)
values ('use_rendiciones_app', 'rendiciones', 'create', 'Enviar rendiciones desde la APK', 'Administracion', true)
on conflict (codigo) do update
set recurso = excluded.recurso, accion = excluded.accion,
    descripcion = excluded.descripcion, grupo = excluded.grupo;

insert into iam.role_permissions (role_id, permission_id)
select r.id, p.id
from iam.roles r
cross join iam.permissions p
where r.codigo = 'ADMIN'
  and p.codigo = 'use_rendiciones_app'
on conflict do nothing;

-- ---------------------------------------------------------------------------
-- 2. Esquema
-- ---------------------------------------------------------------------------
alter table public.tms_postventa_tecnicos
  add column if not exists usuario_id uuid references public.tms_usuarios(id) on delete set null;
create unique index if not exists tms_postventa_tecnicos_usuario_uidx
  on public.tms_postventa_tecnicos (usuario_id) where usuario_id is not null;

-- Auto-vincular técnicos existentes cuyo nombre coincida de forma única con un usuario activo de CCO.
update public.tms_postventa_tecnicos t
set usuario_id = u.id
from (
  select lower(btrim(nombre)) as norm, min(id::text)::uuid as id
  from public.tms_usuarios
  where activo is true
  group by lower(btrim(nombre))
  having count(*) = 1
) u
where t.usuario_id is null
  and lower(btrim(t.nombre)) = u.norm
  and lower(btrim(t.nombre)) <> 'sin asignar'
  and not exists (
    select 1 from public.tms_postventa_tecnicos t2 where t2.usuario_id = u.id
  );

alter table public.rendicion_public_links
  add column if not exists es_app boolean not null default false;
create unique index if not exists rendicion_public_links_one_app_idx
  on public.rendicion_public_links (es_app) where es_app;

insert into public.rendicion_public_links (nombre, token_hash, activo, es_public_default, es_app, max_submissions)
select 'APK Rendiciones CCO', encode(extensions.gen_random_bytes(32), 'hex'), true, false, true, null
where not exists (select 1 from public.rendicion_public_links where es_app);

alter table public.rendiciones
  add column if not exists creado_por_usuario_id uuid references public.tms_usuarios(id) on delete set null;
create index if not exists rendiciones_creado_por_usuario_idx
  on public.rendiciones (creado_por_usuario_id, created_at desc)
  where creado_por_usuario_id is not null;

-- ---------------------------------------------------------------------------
-- 3. Contexto del usuario de la APK
-- ---------------------------------------------------------------------------
create or replace function public._rendicion_app_contexto()
returns table (
  usuario_id uuid,
  usuario_nombre text,
  tecnico_id uuid,
  tecnico_nombre text,
  puede_elegir_tecnico boolean
)
language plpgsql stable security definer set search_path = public
as $$
declare v_user record; v_tec record; v_es_admin boolean;
begin
  select u.id, u.nombre into v_user
  from public.tms_usuarios u
  where u.auth_uid = (select auth.uid()) and u.activo is true
  limit 1;
  if v_user.id is null then
    raise exception 'Usuario no habilitado' using errcode = '42501';
  end if;
  v_es_admin := coalesce(public.usuario_tiene_algun_permiso(array['manage_rendiciones']), false);
  if not v_es_admin and not coalesce(public.usuario_tiene_algun_permiso(array['use_rendiciones_app']), false) then
    raise exception 'Sin permiso para usar la APK de rendiciones' using errcode = '42501';
  end if;
  select t.id, t.nombre into v_tec
  from public.tms_postventa_tecnicos t
  where t.usuario_id = v_user.id and t.activo and lower(btrim(t.nombre)) <> 'sin asignar'
  limit 1;
  if v_tec.id is null and not v_es_admin then
    raise exception 'Tu usuario no está vinculado a un técnico de Postventa' using errcode = '42501';
  end if;
  return query select v_user.id, v_user.nombre::text, v_tec.id, v_tec.nombre::text, (v_tec.id is null and v_es_admin);
end $$;
revoke all on function public._rendicion_app_contexto() from public, anon, authenticated;

-- Ruta de evidencia: <rendicion>/<item>/<uuid>.<ext>, de una rendición propia,
-- creada hace menos de 24 h. Usada por las políticas de Storage.
create or replace function public._rendicion_app_objeto_propio(p_name text, p_para_subir boolean)
returns boolean
language plpgsql stable security definer set search_path = public
as $$
declare v_parts text[]; v_user uuid;
begin
  if p_name !~* '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|png|webp|heic|heif)$' then
    return false;
  end if;
  if not coalesce(public.usuario_tiene_algun_permiso(array['use_rendiciones_app', 'manage_rendiciones']), false) then
    return false;
  end if;
  select u.id into v_user from public.tms_usuarios u
  where u.auth_uid = (select auth.uid()) and u.activo is true limit 1;
  if v_user is null then return false; end if;
  v_parts := string_to_array(p_name, '/');
  return exists (
    select 1
    from public.rendiciones r
    join public.rendicion_items i on i.rendicion_id = r.id
    where r.id = v_parts[1]::uuid
      and i.id = v_parts[2]::uuid
      and r.creado_por_usuario_id = v_user
      and (not p_para_subir or r.created_at > now() - interval '24 hours')
  );
exception when invalid_text_representation then
  return false;
end $$;
revoke all on function public._rendicion_app_objeto_propio(text, boolean) from public, anon;
grant execute on function public._rendicion_app_objeto_propio(text, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. RPCs de la APK
-- ---------------------------------------------------------------------------
create or replace function public.rendicion_app_bootstrap()
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare v_ctx record; v_link record;
begin
  select * into v_ctx from public._rendicion_app_contexto();
  select activo into v_link from public.rendicion_public_links where es_app limit 1;
  return jsonb_build_object(
    'usuario', jsonb_build_object('id', v_ctx.usuario_id, 'nombre', v_ctx.usuario_nombre),
    'tecnico', case when v_ctx.tecnico_id is not null
      then jsonb_build_object('id', v_ctx.tecnico_id, 'nombre', v_ctx.tecnico_nombre)
      else null end,
    'puede_elegir_tecnico', v_ctx.puede_elegir_tecnico,
    'envios_habilitados', coalesce(v_link.activo, false),
    'catalogs', jsonb_build_object(
      'tecnicos', case when v_ctx.puede_elegir_tecnico then coalesce((
        select jsonb_agg(jsonb_build_object('id', t.id, 'nombre', t.nombre) order by t.orden, t.nombre)
        from public.tms_postventa_tecnicos t
        where t.activo and lower(btrim(t.nombre)) <> 'sin asignar'
      ), '[]'::jsonb) else '[]'::jsonb end,
      'categorias', coalesce((select jsonb_agg(jsonb_build_object('codigo', c.codigo, 'nombre', c.nombre) order by c.nombre)
                              from public.rendicion_categorias c where c.activo), '[]'::jsonb),
      'subcategorias', coalesce((select jsonb_agg(jsonb_build_object('codigo', s.codigo, 'nombre', s.nombre) order by s.nombre)
                                 from public.rendicion_subcategorias s where s.activo), '[]'::jsonb),
      'relaciones', coalesce((select jsonb_agg(jsonb_build_object('categoria_codigo', x.categoria_codigo, 'subcategoria_codigo', x.subcategoria_codigo))
                              from public.rendicion_categoria_subcategoria x), '[]'::jsonb)
    )
  );
end $$;
revoke all on function public.rendicion_app_bootstrap() from public, anon;
grant execute on function public.rendicion_app_bootstrap() to authenticated;

create or replace function public.rendicion_app_crear(p_payload jsonb)
returns jsonb
language plpgsql security definer set search_path = public, extensions
as $$
declare
  v_ctx record;
  v_link public.rendicion_public_links%rowtype;
  v_recent integer;
  v_result jsonb;
  v_payload jsonb;
  v_tecnico_id text;
begin
  select * into v_ctx from public._rendicion_app_contexto();
  if jsonb_typeof(p_payload) is distinct from 'object' then
    raise exception 'La rendicion debe tener entre 1 y 15 gastos';
  end if;
  select * into v_link from public.rendicion_public_links where es_app limit 1;
  if v_link.id is null or not v_link.activo then
    raise exception 'Los envíos desde la APK están deshabilitados';
  end if;
  select count(*) into v_recent from public.rendiciones
  where creado_por_usuario_id = v_ctx.usuario_id and created_at > now() - interval '1 hour';
  if v_recent >= 10 then
    raise exception 'Demasiados envios en la última hora. Intenta más tarde';
  end if;

  -- Para técnicos vinculados la identidad siempre viene de la sesión;
  -- solo un administrador sin técnico propio puede indicar solicitante_tecnico_id.
  v_tecnico_id := case
    when v_ctx.tecnico_id is not null then v_ctx.tecnico_id::text
    else nullif(btrim(coalesce(p_payload ->> 'solicitante_tecnico_id', '')), '')
  end;
  if v_tecnico_id is null then
    raise exception 'Tecnico no registrado en Postventa';
  end if;

  v_payload := jsonb_build_object(
    'solicitante_tecnico_id', v_tecnico_id,
    'items', coalesce(p_payload -> 'items', '[]'::jsonb)
  );
  v_result := public.crear_rendicion_publica(
    v_link.token_hash,
    encode(digest(gen_random_bytes(32), 'sha256'), 'hex'),
    v_payload,
    null
  );
  update public.rendiciones
  set creado_por_usuario_id = v_ctx.usuario_id
  where id = (v_result ->> 'id')::uuid;
  return v_result;
end $$;
revoke all on function public.rendicion_app_crear(jsonb) from public, anon;
grant execute on function public.rendicion_app_crear(jsonb) to authenticated;

create or replace function public.rendicion_app_mis_rendiciones(p_limit integer default 50)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare v_ctx record;
begin
  select * into v_ctx from public._rendicion_app_contexto();
  return coalesce((
    select jsonb_agg(x order by x.created_at desc) from (
      select r.id, r.folio, r.fecha_rendicion, r.estado, r.total, r.created_at,
             'REN-' || extract(year from r.fecha_rendicion)::int || '-' || lpad(r.folio::text, 6, '0') as folio_texto,
             public.rendicion_cabecera_completa(r) as cabecera_completa,
             (select count(*) from public.rendicion_items i where i.rendicion_id = r.id) as items,
             (select count(*) from public.rendicion_fotos f where f.rendicion_id = r.id) as fotos
      from public.rendiciones r
      where r.creado_por_usuario_id = v_ctx.usuario_id
      order by r.created_at desc
      limit greatest(1, least(coalesce(p_limit, 50), 200))
    ) x
  ), '[]'::jsonb);
end $$;
revoke all on function public.rendicion_app_mis_rendiciones(integer) from public, anon;
grant execute on function public.rendicion_app_mis_rendiciones(integer) to authenticated;

create or replace function public.rendicion_app_detalle(p_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare v_ctx record; v_result jsonb;
begin
  select * into v_ctx from public._rendicion_app_contexto();
  select jsonb_build_object(
    'rendicion', (to_jsonb(r) - 'view_token_hash' - 'created_ip') || jsonb_build_object(
      'folio_texto', 'REN-' || extract(year from r.fecha_rendicion)::int || '-' || lpad(r.folio::text, 6, '0'),
      'cabecera_completa', public.rendicion_cabecera_completa(r)
    ),
    'items', coalesce((select jsonb_agg(to_jsonb(i) order by i.orden) from public.rendicion_items i where i.rendicion_id = r.id), '[]'::jsonb),
    'fotos', coalesce((select jsonb_agg(jsonb_build_object(
                'id', f.id, 'item_id', f.item_id, 'storage_path', f.storage_path,
                'mime_type', f.mime_type, 'bytes', f.bytes, 'created_at', f.created_at) order by f.created_at)
              from public.rendicion_fotos f where f.rendicion_id = r.id), '[]'::jsonb)
  ) into v_result
  from public.rendiciones r
  where r.id = p_id and r.creado_por_usuario_id = v_ctx.usuario_id;
  if v_result is null then raise exception 'Rendición no encontrada'; end if;
  return v_result;
end $$;
revoke all on function public.rendicion_app_detalle(uuid) from public, anon;
grant execute on function public.rendicion_app_detalle(uuid) to authenticated;

-- Registra una evidencia ya subida a Storage por el propio usuario.
create or replace function public.rendicion_app_registrar_foto(p_rendicion_id uuid, p_item_id uuid, p_path text)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_ctx record;
  v_obj record;
  v_mime text;
  v_bytes bigint;
  v_report_files integer;
  v_item_files integer;
  v_id uuid;
begin
  select * into v_ctx from public._rendicion_app_contexto();
  if split_part(p_path, '/', 1) <> p_rendicion_id::text or split_part(p_path, '/', 2) <> p_item_id::text
     or not public._rendicion_app_objeto_propio(p_path, true) then
    raise exception 'Evidencia inválida';
  end if;
  perform 1 from public.rendiciones where id = p_rendicion_id for update;
  select o.metadata into v_obj from storage.objects o
  where o.bucket_id = 'rendicion-evidencias' and o.name = p_path;
  if v_obj.metadata is null then raise exception 'La evidencia no fue subida'; end if;
  v_mime := v_obj.metadata ->> 'mimetype';
  v_bytes := coalesce((v_obj.metadata ->> 'size')::bigint, 0);
  if v_mime not in ('image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif')
     or v_bytes <= 0 or v_bytes > 1572864 then
    raise exception 'Evidencia inválida';
  end if;
  select count(*) into v_report_files from public.rendicion_fotos where rendicion_id = p_rendicion_id;
  select count(*) into v_item_files from public.rendicion_fotos where item_id = p_item_id;
  if v_report_files >= 10 or v_item_files >= 3 then
    raise exception 'Se alcanzó el máximo de fotos permitido';
  end if;
  insert into public.rendicion_fotos (rendicion_id, item_id, storage_path, mime_type, bytes)
  values (p_rendicion_id, p_item_id, p_path, v_mime, v_bytes)
  on conflict (storage_path) do nothing
  returning id into v_id;
  return jsonb_build_object('ok', true, 'photo_id', v_id);
end $$;
revoke all on function public.rendicion_app_registrar_foto(uuid, uuid, text) from public, anon;
grant execute on function public.rendicion_app_registrar_foto(uuid, uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Administración del vínculo técnico ↔ usuario
-- ---------------------------------------------------------------------------
create or replace function public.rendicion_admin_tecnicos_app()
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
begin
  if not coalesce(public.usuario_tiene_algun_permiso(array['manage_rendiciones']), false) then
    raise exception 'Acceso denegado';
  end if;
  return jsonb_build_object(
    'tecnicos', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', t.id, 'nombre', t.nombre, 'activo', t.activo,
        'usuario_id', t.usuario_id, 'usuario_nombre', u.nombre, 'usuario_email', u.email
      ) order by t.orden, t.nombre)
      from public.tms_postventa_tecnicos t
      left join public.tms_usuarios u on u.id = t.usuario_id
      where lower(btrim(t.nombre)) <> 'sin asignar'
    ), '[]'::jsonb),
    'usuarios', coalesce((
      select jsonb_agg(jsonb_build_object('id', u.id, 'nombre', u.nombre, 'email', u.email) order by u.nombre)
      from public.tms_usuarios u where u.activo is true
    ), '[]'::jsonb),
    'envios_habilitados', coalesce((select activo from public.rendicion_public_links where es_app limit 1), false)
  );
end $$;
revoke all on function public.rendicion_admin_tecnicos_app() from public, anon;
grant execute on function public.rendicion_admin_tecnicos_app() to authenticated;

create or replace function public.rendicion_admin_vincular_tecnico(p_tecnico_id uuid, p_usuario_id uuid)
returns jsonb
language plpgsql security definer set search_path = public
as $$
begin
  if not coalesce(public.usuario_tiene_algun_permiso(array['manage_rendiciones']), false) then
    raise exception 'Acceso denegado';
  end if;
  if p_usuario_id is not null and not exists (
    select 1 from public.tms_usuarios where id = p_usuario_id and activo is true
  ) then
    raise exception 'Usuario inválido';
  end if;
  if p_usuario_id is not null and exists (
    select 1 from public.tms_postventa_tecnicos where usuario_id = p_usuario_id and id <> p_tecnico_id
  ) then
    raise exception 'Ese usuario ya está vinculado a otro técnico';
  end if;
  update public.tms_postventa_tecnicos set usuario_id = p_usuario_id where id = p_tecnico_id;
  if not found then raise exception 'Técnico no encontrado'; end if;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.rendicion_admin_vincular_tecnico(uuid, uuid) from public, anon;
grant execute on function public.rendicion_admin_vincular_tecnico(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 6. Storage: evidencias propias
-- ---------------------------------------------------------------------------
drop policy if exists rendicion_evidencias_app_insert on storage.objects;
create policy rendicion_evidencias_app_insert on storage.objects
for insert to authenticated
with check (
  bucket_id = 'rendicion-evidencias'
  and public._rendicion_app_objeto_propio(name, true)
);

drop policy if exists rendicion_evidencias_app_select on storage.objects;
create policy rendicion_evidencias_app_select on storage.objects
for select to authenticated
using (
  bucket_id = 'rendicion-evidencias'
  and public._rendicion_app_objeto_propio(name, false)
);

commit;
