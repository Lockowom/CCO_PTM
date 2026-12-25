-- Integración automática entre tickets de Postventa y Rendiciones (APK + Web + Admin)

create index if not exists idx_pv_rendicion_vinculos_rendicion
  on public.postventa_rendicion_vinculos (rendicion_id);

grant delete on public.postventa_rendicion_vinculos to authenticated;

drop policy if exists pv_rendicion_eliminar on public.postventa_rendicion_vinculos;
create policy pv_rendicion_eliminar on public.postventa_rendicion_vinculos
  for delete to authenticated using (
    public.pv_puede_adjuntar_documentos()
    and public.usuario_tiene_algun_permiso(array['view_rendiciones', 'manage_rendiciones'])
  );

-- 1. Lista detallada de todas las rendiciones vinculadas a un ticket (sin tope de 500 recientes)
create or replace function public.pv_rendiciones_ticket(p_ticket_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
begin
  if not public.pv_puede_ver_documentos()
     or not coalesce(public.usuario_tiene_algun_permiso(array['view_rendiciones', 'manage_rendiciones']), false) then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;

  return coalesce((
    select jsonb_agg(to_jsonb(x) order by x.vinculado_en desc)
    from (
      select
        r.id,
        'REN-' || extract(year from r.fecha_rendicion)::int || '-' || lpad(r.folio::text, 6, '0') as folio,
        r.fecha_rendicion,
        r.responsable_nombre,
        r.solicitante_tecnico_nombre,
        r.estado,
        r.total,
        r.created_at,
        v.creado_en as vinculado_en,
        public.rendicion_cabecera_completa(r) as cabecera_completa,
        (select count(*) from public.rendicion_items i where i.rendicion_id = r.id) as items,
        (select count(*) from public.rendicion_fotos f where f.rendicion_id = r.id) as fotos
      from public.postventa_rendicion_vinculos v
      join public.rendiciones r on r.id = v.rendicion_id
      where v.ticket_id = p_ticket_id
    ) x
  ), '[]'::jsonb);
end $$;
revoke all on function public.pv_rendiciones_ticket(uuid) from public, anon;
grant execute on function public.pv_rendiciones_ticket(uuid) to authenticated;

-- 2. APK bootstrap: incluye tickets/visitas activas del técnico para asociar directo al rendir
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
    'tickets', coalesce((
      select jsonb_agg(to_jsonb(tk))
      from (
        select
          t.id,
          t.numero,
          t.cliente,
          t.equipo_modelo,
          t.estado,
          t.fecha_programada,
          t.hora_programada,
          t.tecnico_asignado
        from public.tms_postventa_tickets t
        where coalesce(t.estado, '') not in ('Cerrado', 'Cancelado')
          and (
            v_ctx.puede_elegir_tecnico
            or (
              v_ctx.tecnico_nombre is not null
              and lower(btrim(coalesce(t.tecnico_asignado, ''))) = lower(btrim(v_ctx.tecnico_nombre))
            )
          )
        order by t.fecha_programada desc nulls last, t.created_at desc
        limit 50
      ) tk
    ), '[]'::jsonb),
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

-- 3. APK crear: permite enviar ticket_id opcional y crea el vínculo automático en postventa_rendicion_vinculos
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
  v_ticket_id_txt text;
  v_ticket record;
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
  update public.rendiciones
  set creado_por_usuario_id = v_ctx.usuario_id
  where id = (v_result ->> 'id')::uuid;

  if v_ticket.id is not null then
    insert into public.postventa_rendicion_vinculos (ticket_id, rendicion_id, creado_por)
    values (v_ticket.id, (v_result ->> 'id')::uuid, auth.uid())
    on conflict do nothing;

    v_result := v_result || jsonb_build_object(
      'ticket_id', v_ticket.id,
      'ticket_numero', v_ticket.numero,
      'ticket_cliente', v_ticket.cliente
    );
  end if;

  return v_result;
end $$;
revoke all on function public.rendicion_app_crear(jsonb) from public, anon;
grant execute on function public.rendicion_app_crear(jsonb) to authenticated;

-- 4. APK mis rendiciones: incluye ticket vinculado si existe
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
             (select count(*) from public.rendicion_fotos f where f.rendicion_id = r.id) as fotos,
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
      order by r.created_at desc
      limit greatest(1, least(coalesce(p_limit, 50), 200))
    ) x
  ), '[]'::jsonb);
end $$;
revoke all on function public.rendicion_app_mis_rendiciones(integer) from public, anon;
grant execute on function public.rendicion_app_mis_rendiciones(integer) to authenticated;

-- 5. Dashboard admin: incluye tickets asociados a cada rendición
create or replace function public.rendicion_admin_dashboard(p_limit integer default 100)
returns jsonb language plpgsql stable security definer set search_path = public
as $$
begin
  if not coalesce(public.usuario_tiene_algun_permiso(array['view_rendiciones', 'manage_rendiciones']), false) then
    raise exception 'Acceso denegado';
  end if;
  return jsonb_build_object(
    'rendiciones', coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at desc) from (
      select r.id, 'REN-' || extract(year from r.fecha_rendicion)::int || '-' || lpad(r.folio::text, 6, '0') folio,
             r.fecha_rendicion, r.responsable_nombre, r.solicitante_tecnico_nombre,
             r.solicitante_rut, r.solicitante_direccion_area, r.centro_costo_codigo,
             r.centro_costo_nombre, r.tipo_fondo, r.fondo_por_rendir, r.estado, r.total, r.created_at,
             (select count(*) from public.rendicion_items i where i.rendicion_id = r.id) items,
             (select count(*) from public.rendicion_fotos f where f.rendicion_id = r.id) fotos,
             coalesce((
               select jsonb_agg(jsonb_build_object('id', t.id, 'numero', t.numero, 'cliente', t.cliente) order by v.creado_en desc)
               from public.postventa_rendicion_vinculos v
               join public.tms_postventa_tickets t on t.id = v.ticket_id
               where v.rendicion_id = r.id
             ), '[]'::jsonb) tickets
      from public.rendiciones r order by r.created_at desc limit greatest(1, least(coalesce(p_limit, 100), 500))
    ) x), '[]'::jsonb),
    'links', '[]'::jsonb,
    'centros', coalesce((select jsonb_agg(to_jsonb(c) order by c.codigo) from (
      select id, codigo, nombre, activo from public.rendicion_centros_costo where activo
    ) c), '[]'::jsonb),
    'colaboradores', coalesce((select jsonb_agg(to_jsonb(c)) from (
      select id, nombre, activo from public.rendicion_colaboradores where lower(btrim(nombre)) = 'oscar leiva'
    ) c), '[]'::jsonb),
    'por_tecnico', coalesce((select jsonb_agg(to_jsonb(t) order by t.ultima desc) from (
      select coalesce(solicitante_tecnico_nombre, 'Sin identificar') nombre, count(*) cantidad,
             sum(total) total, max(created_at) ultima
      from public.rendiciones group by 1 order by count(*) desc limit 12
    ) t), '[]'::jsonb),
    'storage', jsonb_build_object(
      'archivos', (select count(*) from public.rendicion_fotos),
      'rendicion_bytes', (select coalesce(sum(bytes), 0) from public.rendicion_fotos),
      'bytes', (select coalesce(sum((metadata ->> 'size')::bigint), 0) from storage.objects where bucket_id = 'rendicion-evidencias')
    )
  );
end;
$$;
revoke all on function public.rendicion_admin_dashboard(integer) from public, anon;
grant execute on function public.rendicion_admin_dashboard(integer) to authenticated, service_role;
