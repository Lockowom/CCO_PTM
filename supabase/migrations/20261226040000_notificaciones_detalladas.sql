-- Mejora integral del Centro de Notificaciones:
--   1) Reemplaza UUIDs crudos ("Se creo el ticket 8fcf5077-...") por folios,
--      cliente, equipo, prioridad, ubicación y ruta navegable directa.
--   2) Amplía _notif_render y _evento_despachar para enriquecer payload y
--      placeholders ({folio}, {cliente}, {equipo}, {sku}, {nota}, {detalle}).
--   3) Actualiza las plantillas en public.notificacion_regla y corrige las
--      notificaciones pendientes existentes con UUIDs crudos.

begin;

-- 1) Render ampliado de plantillas
create or replace function public._notif_render(tpl text, ev public.dominio_eventos)
returns text
language sql
immutable
set search_path to 'public'
as $$
  select replace(
    replace(
      replace(
        replace(
          replace(
            replace(
              replace(
                replace(
                  replace(
                    replace(
                      coalesce(tpl, ''),
                      '{agregado}', coalesce(ev.agregado, '')
                    ),
                    '{id}', coalesce(ev.agregado_id, '')
                  ),
                  '{desde}', coalesce(ev.payload->>'desde', '')
                ),
                '{hasta}', coalesce(ev.payload->>'hasta', '')
              ),
              '{actor}', coalesce(ev.actor, '')
            ),
            '{nota}', coalesce(ev.payload->>'nota', '')
          ),
          '{folio}', coalesce(
            nullif(btrim(coalesce(ev.payload->>'folio', '')), ''),
            nullif(btrim(coalesce(ev.payload->>'numero', '')), ''),
            nullif(btrim(coalesce(ev.payload->>'nota', '')), ''),
            coalesce(ev.agregado_id, '')
          )
        ),
        '{cliente}', coalesce(ev.payload->>'cliente', '')
      ),
      '{sku}', coalesce(ev.payload->>'sku', '')
    ),
    '{detalle}', coalesce(
      nullif(btrim(coalesce(ev.payload->>'detalle', '')), ''),
      nullif(btrim(coalesce(ev.payload->>'nota', '')), ''),
      coalesce(ev.agregado_id, '')
    )
  );
$$;

-- 2) Despachador enriquecido: consulta datos reales del ticket/entidad y agrega route
create or replace function public._evento_despachar()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  r public.notificacion_regla;
  v_ev public.dominio_eventos := new;
  v_payload jsonb := coalesce(new.payload, '{}'::jsonb);
  v_t record;
  v_folio text;
  v_detalle text;
  v_ubic text;
begin
  -- Enriquecimiento para Tickets de Post-Venta (evita UUID crudo)
  if upper(coalesce(new.agregado, '')) = 'TICKET_PV' then
    begin
      select
        t.id, t.numero, t.folio_tipo, t.cliente, t.equipo_modelo,
        t.prioridad, t.estado, t.tipo_solicitud, t.tecnico_asignado,
        t.region, t.comuna, t.origen, t.resultado
      into v_t
      from public.tms_postventa_tickets t
      where t.id::text = new.agregado_id
         or t.numero = coalesce(v_payload->>'nota', '')
      limit 1;
    exception when others then
      v_t := null;
    end;

    if v_t.id is not null then
      v_folio := coalesce(nullif(btrim(coalesce(v_t.numero, '')), ''), v_t.folio_tipo, new.agregado_id);
      v_ubic := nullif(
        concat_ws(', ', nullif(btrim(coalesce(v_t.comuna, '')), ''), nullif(btrim(coalesce(v_t.region, '')), '')),
        ''
      );
      v_detalle := concat_ws(
        ' · ',
        nullif(btrim(coalesce(v_t.cliente, '')), ''),
        nullif(btrim(coalesce(v_t.equipo_modelo, '')), ''),
        case when nullif(btrim(coalesce(v_t.prioridad, '')), '') is not null
             then 'Prioridad ' || btrim(v_t.prioridad) else null end,
        v_ubic,
        case when nullif(btrim(coalesce(v_t.tecnico_asignado, '')), '') is not null
              and lower(btrim(v_t.tecnico_asignado)) <> 'sin asignar'
             then 'Técnico: ' || btrim(v_t.tecnico_asignado) else null end
      );
      v_payload := v_payload || jsonb_build_object(
        'tipo', 'POSTVENTA_TICKET',
        'route', '/postventa/tickets',
        'ticket_id', v_t.id,
        'numero', v_folio,
        'folio', v_folio,
        'folio_tipo', v_t.folio_tipo,
        'cliente', v_t.cliente,
        'equipo_modelo', v_t.equipo_modelo,
        'prioridad', v_t.prioridad,
        'estado', v_t.estado,
        'tipo_solicitud', v_t.tipo_solicitud,
        'tecnico', v_t.tecnico_asignado,
        'origen', v_t.origen,
        'detalle', coalesce(nullif(v_detalle, ''), 'Ticket ' || v_folio)
      );
    else
      v_folio := coalesce(nullif(btrim(coalesce(v_payload->>'nota', '')), ''), left(new.agregado_id, 8));
      v_payload := v_payload || jsonb_build_object(
        'tipo', 'POSTVENTA_TICKET',
        'route', '/postventa/tickets',
        'folio', v_folio,
        'detalle', 'Ticket ' || v_folio
      );
    end if;
  elsif upper(coalesce(new.agregado, '')) = 'OT' then
    v_payload := v_payload || jsonb_build_object(
      'tipo', 'TRANSPORTE_OT',
      'route', '/tms/transporte',
      'folio', coalesce(nullif(v_payload->>'nota', ''), new.agregado_id),
      'detalle', coalesce(nullif(v_payload->>'nota', ''), 'Orden ' || left(new.agregado_id, 8))
    );
  elsif upper(coalesce(new.agregado, '')) = 'NV' then
    v_payload := v_payload || jsonb_build_object(
      'tipo', 'NV_ESTADO',
      'route', '/panel/ingresar',
      'folio', coalesce(nullif(v_payload->>'nota', ''), new.agregado_id),
      'detalle', concat_ws(' · ',
        nullif(btrim(coalesce(new.actor, '')), ''),
        case when v_payload->>'desde' is not null or v_payload->>'hasta' is not null
             then coalesce(v_payload->>'desde', '—') || ' → ' || coalesce(v_payload->>'hasta', '—')
             else null end
      )
    );
  elsif upper(coalesce(new.agregado, '')) like 'CALIDAD%' then
    v_payload := v_payload || jsonb_build_object(
      'tipo', 'CALIDAD',
      'route', '/quality/monitoreo',
      'folio', coalesce(nullif(v_payload->>'nota', ''), new.agregado_id),
      'detalle', coalesce(nullif(v_payload->>'nota', ''), new.agregado_id)
    );
  end if;

  v_ev.payload := v_payload;

  for r in select * from public.notificacion_regla where activo and new.nombre ~ evento_patron loop
    insert into public.notificacion (evento_id, regla_id, canal, destinatario_rol, titulo, mensaje, payload, estado)
    values (
      new.id,
      r.id,
      r.canal,
      coalesce(r.destinatario_rol, 'ADMIN'),
      public._notif_render(r.titulo_tpl, v_ev),
      public._notif_render(r.mensaje_tpl, v_ev),
      v_payload,
      'pendiente'
    );
  end loop;
  return new;
end;
$function$;

-- 3) Actualizar plantillas en public.notificacion_regla para textos claros sin UUIDs
update public.notificacion_regla
   set titulo_tpl  = 'Nuevo ticket · {folio}',
       mensaje_tpl = '{detalle}'
 where evento_patron = '^TICKET_PV\.crear$';

update public.notificacion_regla
   set titulo_tpl  = 'Ticket cerrado · {folio}',
       mensaje_tpl = '{detalle}'
 where evento_patron = '^TICKET_PV\.cerrar$';

update public.notificacion_regla
   set titulo_tpl  = 'Entrega registrada · {folio}',
       mensaje_tpl = '{detalle} · Estado: Entregada (POD).'
 where evento_patron = '^OT\.registrar_pod$';

update public.notificacion_regla
   set titulo_tpl  = 'Producto rechazado · {folio}',
       mensaje_tpl = 'Calidad marcó {detalle} como Malo.'
 where evento_patron = '^CALIDAD\.rechazar$';

-- 4) Corregir notificaciones pendientes antiguas que mostraban UUID crudo
update public.notificacion n
   set titulo  = 'Nuevo ticket · ' || coalesce(t.numero, n.payload->>'nota', 'Postventa'),
       mensaje = coalesce(
         nullif(concat_ws(
           ' · ',
           nullif(btrim(coalesce(t.cliente, '')), ''),
           nullif(btrim(coalesce(t.equipo_modelo, '')), ''),
           case when nullif(btrim(coalesce(t.prioridad, '')), '') is not null
                then 'Prioridad ' || btrim(t.prioridad) else null end,
           nullif(concat_ws(', ', nullif(btrim(coalesce(t.comuna, '')), ''), nullif(btrim(coalesce(t.region, '')), '')), '')
         ), ''),
         'Ticket ' || coalesce(t.numero, n.payload->>'nota', '') || ' ingresado en Postventa.'
       ),
       payload = coalesce(n.payload, '{}'::jsonb) || jsonb_build_object(
         'tipo', 'POSTVENTA_TICKET',
         'route', '/postventa/tickets',
         'numero', coalesce(t.numero, n.payload->>'nota'),
         'folio', coalesce(t.numero, n.payload->>'nota'),
         'cliente', t.cliente,
         'equipo_modelo', t.equipo_modelo,
         'prioridad', t.prioridad,
         'estado', coalesce(t.estado, n.payload->>'hasta')
       )
  from public.tms_postventa_tickets t
 where n.estado = 'pendiente'
   and n.titulo = 'Nuevo ticket'
   and n.mensaje ~ '^Se cre[oó] el ticket [0-9a-f-]{36}\.$'
   and (
     t.numero = n.payload->>'nota'
     or t.id::text = substring(n.mensaje from '([0-9a-f-]{36})')
   );

-- Si el ticket ya fue eliminado pero quedó la notificación pendiente con UUID, reemplazar por el folio de payload.nota
update public.notificacion n
   set titulo  = 'Nuevo ticket · ' || coalesce(nullif(n.payload->>'nota', ''), 'Postventa'),
       mensaje = 'Ticket ' || coalesce(nullif(n.payload->>'nota', ''), '') || ' registrado en Postventa.',
       payload = coalesce(n.payload, '{}'::jsonb) || jsonb_build_object(
         'tipo', 'POSTVENTA_TICKET',
         'route', '/postventa/tickets',
         'folio', nullif(n.payload->>'nota', '')
       )
 where n.estado = 'pendiente'
   and n.titulo = 'Nuevo ticket'
   and n.mensaje ~ '^Se cre[oó] el ticket [0-9a-f-]{36}\.$';

commit;
