-- Correcciones puntuales: ticket opcional y relación de categorías existente.
begin;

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

  if v_ticket_id_txt is not null then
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

revoke execute on function public.rendicion_app_crear(jsonb) from public, anon;
grant execute on function public.rendicion_app_crear(jsonb) to authenticated, service_role;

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
    from public.rendicion_categoria_subcategoria rel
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

commit;
