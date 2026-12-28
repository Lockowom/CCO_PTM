-- Rendiciones abiertas multi-día (actividades de varios días / 1 semana):
--   1) Agrega estado 'Abierta' a public.rendiciones.
--   2) Permite subir fotos durante toda la vigencia de una rendición 'Abierta'
--      (sin límite de 24h) y amplía el tope total a 40 fotos por rendición (3 por gasto).
--   3) Extiende rendicion_app_crear con `mantener_abierta: true` y agrega
--      rendicion_app_agregar_items + rendicion_app_finalizar.
--   4) Ordena las rendiciones 'Abierta' primero en rendicion_app_mis_rendiciones
--      e incluye ticket_id para evitar duplicar rendiciones sobre un mismo ticket.

begin;

-- 1) Permitir estado 'Abierta'
alter table public.rendiciones drop constraint if exists rendicion_estado_check;
alter table public.rendiciones
  add constraint rendicion_estado_check
  check (estado = any (array[
    'Abierta'::text,
    'Pendiente completar'::text,
    'Enviada'::text,
    'En revision'::text,
    'Aprobada'::text,
    'Rechazada'::text
  ]));

-- 2) Permitir subida de evidencias mientras la rendición esté 'Abierta' (aunque pasen >24h)
create or replace function public._rendicion_app_objeto_propio(p_name text, p_para_subir boolean)
returns boolean
language plpgsql
stable security definer
set search_path to 'public'
as $function$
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
      and (not p_para_subir or r.estado = 'Abierta' or r.created_at > now() - interval '24 hours')
  );
exception when invalid_text_representation then
  return false;
end $function$;

-- 3) Ampliar tope total de fotos por rendición (40 fotos para actividades de varios días; 3 por gasto)
create or replace function public.rendicion_app_registrar_foto(
  p_rendicion_id uuid,
  p_item_id uuid,
  p_path text
)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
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
  if v_report_files >= 40 or v_item_files >= 3 then
    raise exception 'Se alcanzó el máximo de fotos permitido';
  end if;
  insert into public.rendicion_fotos (rendicion_id, item_id, storage_path, mime_type, bytes)
  values (p_rendicion_id, p_item_id, p_path, v_mime, v_bytes)
  on conflict (storage_path) do nothing
  returning id into v_id;
  return jsonb_build_object('ok', true, 'photo_id', v_id);
end $function$;

-- 4) Extender rendicion_app_crear para soportar mantener_abierta: true
create or replace function public.rendicion_app_crear(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'extensions'
as $function$
declare
  v_ctx record;
  v_link public.rendicion_public_links%rowtype;
  v_recent integer;
  v_result jsonb;
  v_payload jsonb;
  v_tecnico_id text;
  v_ticket_id_txt text;
  v_ticket record;
  v_abierta boolean := coalesce((p_payload ->> 'mantener_abierta')::boolean, false);
  v_rend_id uuid;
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
  if v_recent >= 15 then
    raise exception 'Demasiados envios en la última hora. Intenta más tarde';
  end if;

  v_tecnico_id := case
    when v_ctx.tecnico_id is not null then v_ctx.tecnico_id::text
    else nullif(btrim(coalesce(p_payload ->> 'solicitante_tecnico_id', '')), '')
  end;
  if v_tecnico_id is null then
    raise exception 'Tecnico no registrado en Postventa';
  end if;

  v_ticket_id_txt := nullif(btrim(coalesce(p_payload ->> 'ticket_id', '')), '');
  if v_ticket_id_txt is not null then
    begin
      select id, numero, cliente into v_ticket
      from public.tms_postventa_tickets
      where id = v_ticket_id_txt::uuid;
    exception when invalid_text_representation then
      raise exception 'Ticket de Postventa no encontrado';
    end;
    if v_ticket.id is null then
      raise exception 'Ticket de Postventa no encontrado';
    end if;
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
  v_rend_id := (v_result ->> 'id')::uuid;

  update public.rendiciones
  set creado_por_usuario_id = v_ctx.usuario_id,
      estado = case when v_abierta then 'Abierta' else estado end
  where id = v_rend_id;

  if v_abierta then
    v_result := v_result || jsonb_build_object('estado', 'Abierta');
  end if;

  if v_ticket.id is not null then
    insert into public.postventa_rendicion_vinculos (ticket_id, rendicion_id, creado_por)
    values (v_ticket.id, v_rend_id, auth.uid())
    on conflict do nothing;

    v_result := v_result || jsonb_build_object(
      'ticket_id', v_ticket.id,
      'ticket_numero', v_ticket.numero,
      'ticket_cliente', v_ticket.cliente
    );
  end if;

  return v_result;
end $function$;

-- 5) Nueva RPC: agregar más gastos a una rendición 'Abierta' existente
create or replace function public.rendicion_app_agregar_items(
  p_rendicion_id uuid,
  p_items jsonb
)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_ctx record;
  v_rend public.rendiciones%rowtype;
  v_item jsonb;
  v_orden integer;
  v_existentes integer;
  v_fecha date;
  v_cat_cod text;
  v_sub_cod text;
  v_cat_nom text;
  v_sub_nom text;
  v_desc text;
  v_monto numeric;
  v_tipo_doc text;
  v_num_doc text;
  v_new_id uuid;
  v_item_ids jsonb := '[]'::jsonb;
  v_total numeric;
begin
  select * into v_ctx from public._rendicion_app_contexto();

  select * into v_rend
  from public.rendiciones
  where id = p_rendicion_id
  for update;

  if v_rend.id is null or v_rend.creado_por_usuario_id is distinct from v_ctx.usuario_id then
    raise exception 'Rendición no encontrada';
  end if;
  if v_rend.estado <> 'Abierta' then
    raise exception 'La rendición ya fue cerrada y no admite nuevos gastos';
  end if;

  if jsonb_typeof(p_items) is distinct from 'array'
     or jsonb_array_length(p_items) < 1
     or jsonb_array_length(p_items) > 15 then
    raise exception 'La rendicion debe tener entre 1 y 15 gastos por envío';
  end if;

  select count(*), coalesce(max(orden), 0)
  into v_existentes, v_orden
  from public.rendicion_items
  where rendicion_id = p_rendicion_id;

  if v_existentes + jsonb_array_length(p_items) > 50 then
    raise exception 'Se alcanzó el máximo de 50 gastos por rendición';
  end if;

  for v_item in select value from jsonb_array_elements(p_items) loop
    v_orden := v_orden + 1;
    begin
      v_fecha := (v_item ->> 'fecha')::date;
    exception when others then
      raise exception 'Fecha invalida en gasto #%', v_orden;
    end;
    if v_fecha is null then
      raise exception 'Fecha invalida en gasto #%', v_orden;
    end if;

    v_cat_cod := btrim(coalesce(v_item ->> 'categoria_codigo', ''));
    v_sub_cod := btrim(coalesce(v_item ->> 'subcategoria_codigo', ''));
    select c.nombre, s.nombre
    into v_cat_nom, v_sub_nom
    from public.rendicion_categoria_subcategorias rel
    join public.rendicion_categorias c on c.codigo = rel.categoria_codigo
    join public.rendicion_subcategorias s on s.codigo = rel.subcategoria_codigo
    where rel.categoria_codigo = v_cat_cod
      and rel.subcategoria_codigo = v_sub_cod
    limit 1;

    if v_cat_nom is null or v_sub_nom is null then
      raise exception 'Categoria/subcategoria invalida en gasto #%', v_orden;
    end if;

    v_desc := btrim(coalesce(v_item ->> 'descripcion', ''));
    if length(v_desc) < 3 then
      raise exception 'La descripcion es obligatoria en gasto #%', v_orden;
    end if;

    begin
      v_monto := (v_item ->> 'monto')::numeric;
    exception when others then
      raise exception 'Monto invalido en gasto #%', v_orden;
    end;
    if v_monto is null or v_monto <= 0 then
      raise exception 'Monto invalido en gasto #%', v_orden;
    end if;

    v_tipo_doc := btrim(coalesce(v_item ->> 'tipo_documento', ''));
    if v_tipo_doc = '' then
      raise exception 'Tipo de documento invalido en gasto #%', v_orden;
    end if;
    v_num_doc := nullif(btrim(coalesce(v_item ->> 'numero_documento', '')), '');

    insert into public.rendicion_items (
      rendicion_id, orden, fecha,
      categoria_codigo, subcategoria_codigo,
      categoria_nombre, subcategoria_nombre,
      descripcion, monto, tipo_documento, numero_documento
    )
    values (
      p_rendicion_id, v_orden, v_fecha,
      v_cat_cod, v_sub_cod,
      v_cat_nom, v_sub_nom,
      v_desc, v_monto, v_tipo_doc, v_num_doc
    )
    returning id into v_new_id;

    v_item_ids := v_item_ids || to_jsonb(v_new_id);
  end loop;

  select coalesce(sum(monto), 0) into v_total
  from public.rendicion_items
  where rendicion_id = p_rendicion_id;

  update public.rendiciones
  set total = v_total
  where id = p_rendicion_id;

  return jsonb_build_object(
    'id', v_rend.id,
    'folio', v_rend.folio,
    'folio_texto', 'REN-' || extract(year from v_rend.fecha_rendicion)::int || '-' || lpad(v_rend.folio::text, 6, '0'),
    'estado', v_rend.estado,
    'total', v_total,
    'item_ids', v_item_ids
  );
end $function$;

revoke execute on function public.rendicion_app_agregar_items(uuid, jsonb) from public, anon;
grant execute on function public.rendicion_app_agregar_items(uuid, jsonb) to authenticated, service_role;

-- 6) Nueva RPC: finalizar y enviar una rendición 'Abierta'
create or replace function public.rendicion_app_finalizar(p_rendicion_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_ctx record;
  v_rend public.rendiciones%rowtype;
  v_count integer;
  v_total numeric;
begin
  select * into v_ctx from public._rendicion_app_contexto();

  select * into v_rend
  from public.rendiciones
  where id = p_rendicion_id
  for update;

  if v_rend.id is null or v_rend.creado_por_usuario_id is distinct from v_ctx.usuario_id then
    raise exception 'Rendición no encontrada';
  end if;
  if v_rend.estado <> 'Abierta' then
    raise exception 'Esta rendición ya fue finalizada';
  end if;

  select count(*), coalesce(sum(monto), 0)
  into v_count, v_total
  from public.rendicion_items
  where rendicion_id = p_rendicion_id;

  if v_count < 1 then
    raise exception 'La rendicion debe tener al menos 1 gasto antes de finalizar';
  end if;

  update public.rendiciones
  set estado = 'Pendiente completar',
      total = v_total,
      fecha_rendicion = (now() at time zone 'America/Santiago')::date
  where id = p_rendicion_id
  returning * into v_rend;

  return jsonb_build_object(
    'id', v_rend.id,
    'folio', v_rend.folio,
    'folio_texto', 'REN-' || extract(year from v_rend.fecha_rendicion)::int || '-' || lpad(v_rend.folio::text, 6, '0'),
    'estado', v_rend.estado,
    'total', v_rend.total
  );
end $function$;

revoke execute on function public.rendicion_app_finalizar(uuid) from public, anon;
grant execute on function public.rendicion_app_finalizar(uuid) to authenticated, service_role;

-- 7) Actualizar rendicion_app_mis_rendiciones: 'Abierta' primero + ticket_id incluido
create or replace function public.rendicion_app_mis_rendiciones(p_limit integer DEFAULT 50)
returns jsonb
language plpgsql
stable security definer
set search_path to 'public'
as $function$
declare v_ctx record;
begin
  select * into v_ctx from public._rendicion_app_contexto();
  return coalesce((
    select jsonb_agg(
      x order by (case when x.estado = 'Abierta' then 0 else 1 end), x.created_at desc
    ) from (
      select r.id, r.folio, r.fecha_rendicion, r.estado, r.total, r.created_at,
             'REN-' || extract(year from r.fecha_rendicion)::int || '-' || lpad(r.folio::text, 6, '0') as folio_texto,
             public.rendicion_cabecera_completa(r) as cabecera_completa,
             (select count(*) from public.rendicion_items i where i.rendicion_id = r.id) as items,
             (select count(*) from public.rendicion_fotos f where f.rendicion_id = r.id) as fotos,
             (
               select v.ticket_id
               from public.postventa_rendicion_vinculos v
               where v.rendicion_id = r.id
               order by v.creado_en desc
               limit 1
             ) as ticket_id,
             (
               select t.numero
               from public.postventa_rendicion_vinculos v
               join public.tms_postventa_tickets t on t.id = v.ticket_id
               where v.rendicion_id = r.id
               order by v.creado_en desc
               limit 1
             ) as ticket_numero,
             (
               select t.cliente
               from public.postventa_rendicion_vinculos v
               join public.tms_postventa_tickets t on t.id = v.ticket_id
               where v.rendicion_id = r.id
               order by v.creado_en desc
               limit 1
             ) as ticket_cliente
      from public.rendiciones r
      where r.creado_por_usuario_id = v_ctx.usuario_id
      order by (case when r.estado = 'Abierta' then 0 else 1 end), r.created_at desc
      limit greatest(1, least(coalesce(p_limit, 50), 200))
    ) x
  ), '[]'::jsonb);
end $function$;

commit;
