-- Notificación transversal automática hacia Inventario (Traspasos) cuando:
--   1) Postventa resuelve/cierra un ticket vinculado a Calidad
--      (accion_folio, informe_numero o folio_tipo CAL-*).
--   2) Postventa resuelve una acción de Calidad (tms_calidad_acciones.area_responsable = 'POSTVENTA'
--      y estado cambia a 'RESUELTA').
--
-- Emite aviso en public.tms_notificaciones (destinatario_rol = 'INVENTARIO')
-- y en public.notificacion (in-app) a usuarios activos de Inventario/Admin,
-- con ruta directa a /inventory/traspasos. Nunca bloquea el guardado.

begin;

create or replace function public._notificar_inventario_traspaso_pendiente(
  p_titulo text,
  p_mensaje text,
  p_payload jsonb,
  p_origen text default 'POSTVENTA'
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid;
begin
  -- 1) Registro en tms_notificaciones para el rol INVENTARIO
  begin
    insert into public.tms_notificaciones (tipo, titulo, mensaje, destinatario_rol, payload, origen)
    values (
      'POSTVENTA_RESUELTO_TRASPASO',
      p_titulo,
      p_mensaje,
      'INVENTARIO',
      coalesce(p_payload, '{}'::jsonb),
      coalesce(p_origen, 'POSTVENTA')
    );
  exception when others then
    null;
  end;

  -- 2) Notificación in-app en public.notificacion a usuarios activos de Inventario/Admin
  for v_uid in
    select u.id
    from public.tms_usuarios u
    where u.activo is true
      and (
        upper(coalesce(u.rol, '')) in ('ADMIN', 'INVENTARIO', 'INVENTARIO_', 'BODEGA', 'JEFE_BODEGA')
        or coalesce(u.es_admin_delegado, false) is true
        or (
          u.permisos is not null
          and (
            u.permisos ? 'manage_inventory'
            or u.permisos ? 'view_traspasos'
          )
        )
      )
  loop
    begin
      insert into public.notificacion (canal, destinatario_id, titulo, mensaje, payload)
      values (
        'in-app',
        v_uid,
        p_titulo,
        p_mensaje,
        coalesce(p_payload, '{}'::jsonb) || jsonb_build_object(
          'tipo', 'POSTVENTA_RESUELTO_TRASPASO',
          'route', '/inventory/traspasos'
        )
      );
    exception when others then
      null;
    end;
  end loop;
end;
$$;

revoke all on function public._notificar_inventario_traspaso_pendiente(text, text, jsonb, text)
  from public, anon, authenticated;

-- Trigger 1: Ticket de Postventa vinculado a Calidad se resuelve o cierra
create or replace function public._trg_pv_ticket_calidad_resuelto_inv()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_es_calidad boolean;
  v_nuevo_resuelto boolean;
  v_antes_resuelto boolean;
  v_titulo text;
  v_mensaje text;
  v_folio text;
begin
  v_es_calidad := (
    nullif(btrim(coalesce(new.accion_folio, '')), '') is not null
    or nullif(btrim(coalesce(new.informe_numero, '')), '') is not null
    or upper(coalesce(new.folio_tipo, '')) like 'CAL%'
  );
  if not v_es_calidad then
    return new;
  end if;

  v_nuevo_resuelto := lower(btrim(coalesce(new.estado, ''))) in ('cerrado', 'resuelto');
  v_antes_resuelto := lower(btrim(coalesce(old.estado, ''))) in ('cerrado', 'resuelto');
  if not v_nuevo_resuelto or v_antes_resuelto then
    return new;
  end if;

  v_folio := coalesce(
    nullif(btrim(coalesce(new.folio_tipo, '')), ''),
    nullif(btrim(coalesce(new.numero, '')), ''),
    'Ticket PV'
  );
  v_titulo := 'Postventa resolvió ticket de Calidad · Traspaso pendiente';
  v_mensaje := v_folio
    || case when nullif(btrim(coalesce(new.accion_folio, '')), '') is not null
            then ' (' || btrim(new.accion_folio) || ')' else '' end
    || ' · ' || coalesce(nullif(btrim(coalesce(new.equipo_modelo, '')), ''), 'Equipo/SKU')
    || ' · Cliente: ' || coalesce(nullif(btrim(coalesce(new.cliente, '')), ''), 'Sin cliente')
    || ' · Listo para gestionar traspaso en Inventario.';

  perform public._notificar_inventario_traspaso_pendiente(
    v_titulo,
    v_mensaje,
    jsonb_build_object(
      'source', 'postventa_ticket',
      'ticket_id', new.id,
      'numero', new.numero,
      'folio_tipo', new.folio_tipo,
      'accion_folio', new.accion_folio,
      'informe_numero', new.informe_numero,
      'equipo_modelo', new.equipo_modelo,
      'cliente', new.cliente,
      'estado', new.estado,
      'route', '/inventory/traspasos'
    ),
    'POSTVENTA'
  );

  return new;
end;
$$;

revoke all on function public._trg_pv_ticket_calidad_resuelto_inv()
  from public, anon, authenticated;

drop trigger if exists trg_pv_ticket_calidad_resuelto_inv on public.tms_postventa_tickets;
create trigger trg_pv_ticket_calidad_resuelto_inv
after update of estado on public.tms_postventa_tickets
for each row execute function public._trg_pv_ticket_calidad_resuelto_inv();

-- Trigger 2: Acción de Calidad en área POSTVENTA cambia a RESUELTA
create or replace function public._trg_calidad_accion_pv_resuelta_inv()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_titulo text;
  v_mensaje text;
begin
  if upper(coalesce(new.area_responsable, '')) <> 'POSTVENTA' then
    return new;
  end if;

  if upper(coalesce(new.estado, '')) <> 'RESUELTA'
     or upper(coalesce(old.estado, '')) = 'RESUELTA' then
    return new;
  end if;

  v_titulo := 'Postventa resolvió tarea de Calidad · Traspaso pendiente';
  v_mensaje := coalesce(nullif(btrim(coalesce(new.folio, '')), ''), 'ACC')
    || ' · SKU ' || coalesce(nullif(btrim(coalesce(new.codigo_producto, '')), ''), 'S/C')
    || case when nullif(btrim(coalesce(new.producto, '')), '') is not null
            then ' (' || left(btrim(new.producto), 50) || ')' else '' end
    || case when nullif(btrim(coalesce(new.resolucion, '')), '') is not null
            then ' · Resolución: ' || left(btrim(new.resolucion), 90) else '' end;

  perform public._notificar_inventario_traspaso_pendiente(
    v_titulo,
    v_mensaje,
    jsonb_build_object(
      'source', 'calidad_accion_postventa',
      'accion_id', new.id,
      'folio', new.folio,
      'codigo_producto', new.codigo_producto,
      'producto', new.producto,
      'partida', new.partida,
      'ubicacion', new.ubicacion,
      'cantidad', new.cantidad,
      'bodega_destino', new.bodega_destino,
      'resolucion', new.resolucion,
      'route', '/inventory/traspasos'
    ),
    'POSTVENTA'
  );

  return new;
end;
$$;

revoke all on function public._trg_calidad_accion_pv_resuelta_inv()
  from public, anon, authenticated;

drop trigger if exists trg_calidad_accion_pv_resuelta_inv on public.tms_calidad_acciones;
create trigger trg_calidad_accion_pv_resuelta_inv
after update of estado on public.tms_calidad_acciones
for each row execute function public._trg_calidad_accion_pv_resuelta_inv();

commit;
