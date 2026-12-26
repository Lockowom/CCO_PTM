-- Corrige eliminar_pv_ticket para limpiar postventa_documentos (FK ON DELETE RESTRICT)
-- antes de eliminar el ticket y evitar bloqueos al borrar tickets con adjuntos.

begin;

create or replace function public.eliminar_pv_ticket(
  p_numero text,
  p_descartar boolean default true
)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v record;
  v_id uuid;
begin
  select * into v from public._pv_assert(true);

  select id into v_id
  from public.tms_postventa_tickets
  where numero = p_numero;

  if v_id is null then
    raise exception 'Ticket % no encontrado', p_numero;
  end if;

  if p_descartar then
    insert into public.tms_postventa_descartados (id_correo, motivo, descartado_por, descartado_por_nombre)
    select c.id_correo, 'caso eliminado', v.uid, v.nombre
    from public.tms_postventa_correos c
    where c.ticket_id = v_id
    on conflict (id_correo) do nothing;

    insert into public.tms_postventa_descartados (id_correo, motivo, descartado_por, descartado_por_nombre)
    select t.id_correo, 'caso eliminado', v.uid, v.nombre
    from public.tms_postventa_tickets t
    where t.id = v_id and t.id_correo is not null
    on conflict (id_correo) do nothing;
  end if;

  -- Limpia documentos adjuntos (FK ON DELETE RESTRICT) antes de borrar el ticket.
  delete from public.postventa_documentos where ticket_id = v_id;

  delete from public.tms_postventa_tickets where id = v_id;
end;
$function$;

revoke all on function public.eliminar_pv_ticket(text, boolean) from public, anon;
grant execute on function public.eliminar_pv_ticket(text, boolean) to authenticated, service_role;

commit;
