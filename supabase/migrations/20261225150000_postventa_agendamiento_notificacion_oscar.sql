-- Notificación in-app exclusiva para Oscar Leiva cuando se agenda o reagenda
-- una visita en Postventa (tms_postventa_tickets.fecha_programada / hora_programada).
-- No bloquea el guardado si el destinatario no está disponible o ocurre un error.

begin;

drop policy if exists pv_agendamiento_aviso_privado on public.notificacion;
create policy pv_agendamiento_aviso_privado on public.notificacion
as restrictive for select to authenticated
using (
  coalesce(payload ->> 'tipo', '') <> 'POSTVENTA_AGENDAMIENTO_OSCAR'
  or exists (
    select 1 from public.tms_usuarios u
    where u.auth_uid = auth.uid()
      and u.activo is true
      and u.id = notificacion.destinatario_id
  )
);

create or replace function public._pv_notificar_agendamiento_oscar()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_receptor uuid;
  v_n integer;
  v_es_reagendamiento boolean;
  v_titulo text;
  v_fecha text;
  v_hora text;
  v_tecnico text;
  v_mensaje text;
begin
  if new.fecha_programada is null then
    return new;
  end if;

  if tg_op = 'UPDATE'
     and old.fecha_programada is not distinct from new.fecha_programada
     and old.hora_programada is not distinct from new.hora_programada then
    return new;
  end if;

  select count(*) into v_n
  from public.tms_usuarios
  where activo is true and lower(btrim(nombre)) = 'oscar leiva';

  if v_n <> 1 then
    return new;
  end if;

  select id into v_receptor
  from public.tms_usuarios
  where activo is true and lower(btrim(nombre)) = 'oscar leiva';

  v_es_reagendamiento := (tg_op = 'UPDATE' and old.fecha_programada is not null);
  v_titulo := case
    when v_es_reagendamiento then 'Reagendamiento de Postventa'
    else 'Nuevo agendamiento de Postventa'
  end;

  v_fecha := to_char(new.fecha_programada, 'DD/MM/YYYY');
  v_hora := nullif(left(btrim(coalesce(new.hora_programada, '')), 5), '');
  v_tecnico := coalesce(nullif(btrim(coalesce(new.tecnico_asignado, '')), ''), 'Sin asignar');

  v_mensaje := coalesce(nullif(btrim(coalesce(new.numero, '')), ''), 'Ticket')
    || ' · ' || coalesce(nullif(btrim(coalesce(new.cliente, '')), ''), 'Sin cliente')
    || ' · ' || v_fecha
    || case when v_hora is not null then ' ' || v_hora else '' end
    || ' · Técnico: ' || v_tecnico;

  begin
    insert into public.notificacion (canal, destinatario_id, titulo, mensaje, payload)
    values (
      'in-app',
      v_receptor,
      v_titulo,
      v_mensaje,
      jsonb_build_object(
        'tipo', 'POSTVENTA_AGENDAMIENTO_OSCAR',
        'route', '/postventa/tickets',
        'ticket_id', new.id,
        'numero', new.numero,
        'cliente', new.cliente,
        'fecha_programada', new.fecha_programada,
        'hora_programada', v_hora,
        'tecnico', v_tecnico,
        'reagendamiento', v_es_reagendamiento
      )
    );
  exception when others then
    null;
  end;

  return new;
end $$;

revoke all on function public._pv_notificar_agendamiento_oscar() from public, anon, authenticated;

drop trigger if exists trg_pv_agendamiento_oscar on public.tms_postventa_tickets;
create trigger trg_pv_agendamiento_oscar
after insert or update of fecha_programada, hora_programada on public.tms_postventa_tickets
for each row execute function public._pv_notificar_agendamiento_oscar();

commit;
