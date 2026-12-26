-- Consulta pública segura de seguimiento de ticket de Postventa por folio exacto.
-- Usada en /soporte ("Hacer seguimiento de mi ticket").
-- Solo retorna estado, fechas, equipo, visita programada e hitos de estado
-- (sin exponer datos de contacto, correos, notas internas ni información comercial).

begin;

create or replace function public.consultar_pv_ticket_publico(p_folio text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_q text := upper(btrim(coalesce(p_folio, '')));
  v_t record;
  v_hist jsonb;
begin
  if length(v_q) < 4 or length(v_q) > 40 then
    return jsonb_build_object('found', false, 'error', 'Ingresa un número de folio válido (ej. TKT-2026-931).');
  end if;

  select
    t.id,
    t.numero,
    t.folio_tipo,
    t.estado,
    t.prioridad,
    t.tipo_solicitud,
    t.equipo_modelo,
    t.numero_serie,
    t.region,
    t.comuna,
    t.tecnico_asignado,
    t.fecha_apertura,
    t.fecha_programada,
    t.hora_programada,
    t.fecha_cierre,
    t.resultado,
    t.created_at,
    t.updated_at
  into v_t
  from public.tms_postventa_tickets t
  where upper(btrim(coalesce(t.numero, ''))) = v_q
     or upper(btrim(coalesce(t.folio_tipo, ''))) = v_q
  limit 1;

  if v_t.id is null then
    return jsonb_build_object('found', false, 'error', 'No encontramos un ticket con el folio ingresado. Verifica el código e intenta nuevamente.');
  end if;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'estado_anterior', h.estado_anterior,
        'estado_nuevo', h.estado_nuevo,
        'resultado', h.resultado,
        'created_at', h.created_at
      )
      order by h.created_at desc
    ),
    '[]'::jsonb
  )
  into v_hist
  from (
    select estado_anterior, estado_nuevo, resultado, created_at
    from public.tms_postventa_historial
    where ticket_id = v_t.id
    order by created_at desc
    limit 15
  ) h;

  return jsonb_build_object(
    'found', true,
    'ticket', jsonb_build_object(
      'numero', v_t.numero,
      'folio_tipo', v_t.folio_tipo,
      'estado', v_t.estado,
      'prioridad', v_t.prioridad,
      'tipo_solicitud', v_t.tipo_solicitud,
      'equipo_modelo', v_t.equipo_modelo,
      'numero_serie', v_t.numero_serie,
      'region', v_t.region,
      'comuna', v_t.comuna,
      'tecnico_asignado', case
        when nullif(btrim(coalesce(v_t.tecnico_asignado, '')), '') is null
          or lower(btrim(v_t.tecnico_asignado)) = 'sin asignar'
        then null
        else btrim(v_t.tecnico_asignado)
      end,
      'fecha_apertura', v_t.fecha_apertura,
      'fecha_programada', v_t.fecha_programada,
      'hora_programada', v_t.hora_programada,
      'fecha_cierre', v_t.fecha_cierre,
      'resultado', v_t.resultado,
      'created_at', v_t.created_at,
      'updated_at', v_t.updated_at,
      'historial', v_hist
    )
  );
end;
$$;

revoke all on function public.consultar_pv_ticket_publico(text) from public;
grant execute on function public.consultar_pv_ticket_publico(text) to anon, authenticated, service_role;

commit;
