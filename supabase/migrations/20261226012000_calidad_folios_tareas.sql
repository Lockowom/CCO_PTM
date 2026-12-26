-- Folios correlativos automáticos desde el inicio para todas las tareas de Calidad:
--   - Hito 1 (Ingreso):      CAL-ING-0001
--   - Hito 2 (Asignaciones): CAL-ASG-0001
--   - Hito 3 (Salida):       CAL-SAL-0001
-- Conserva intacto `tms_calidad_tareas.folio` (CERT- / ACTA-) emitido al firmar.

create sequence if not exists public.seq_calidad_folio_ingreso start 1;
create sequence if not exists public.seq_calidad_folio_salida start 1;
create sequence if not exists public.seq_calidad_folio_asignacion start 1;

alter table public.tms_calidad_tareas
  add column if not exists folio_tarea text;

alter table public.tms_calidad_asignaciones
  add column if not exists folio_tarea text;

create or replace function public._calidad_asignar_folio_tarea()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.folio_tarea is null or btrim(new.folio_tarea) = '' then
    if new.tipo = 'CERTIFICADO_SALIDA' then
      new.folio_tarea := 'CAL-SAL-' || lpad(nextval('public.seq_calidad_folio_salida')::text, 4, '0');
    else
      new.folio_tarea := 'CAL-ING-' || lpad(nextval('public.seq_calidad_folio_ingreso')::text, 4, '0');
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public._calidad_asignar_folio_tarea() from public, anon, authenticated;

drop trigger if exists trg_calidad_tareas_folio_tarea on public.tms_calidad_tareas;
create trigger trg_calidad_tareas_folio_tarea
  before insert on public.tms_calidad_tareas
  for each row execute function public._calidad_asignar_folio_tarea();

create or replace function public._calidad_asignar_folio_asignacion()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.folio_tarea is null or btrim(new.folio_tarea) = '' then
    new.folio_tarea := 'CAL-ASG-' || lpad(nextval('public.seq_calidad_folio_asignacion')::text, 4, '0');
  end if;
  return new;
end;
$$;
revoke all on function public._calidad_asignar_folio_asignacion() from public, anon, authenticated;

drop trigger if exists trg_calidad_asignaciones_folio_tarea on public.tms_calidad_asignaciones;
create trigger trg_calidad_asignaciones_folio_tarea
  before insert on public.tms_calidad_asignaciones
  for each row execute function public._calidad_asignar_folio_asignacion();

-- Backfill ordenado cronológicamente para tareas y asignaciones ya existentes
do $$
declare
  r record;
begin
  for r in
    select id, tipo
    from public.tms_calidad_tareas
    where folio_tarea is null or btrim(folio_tarea) = ''
    order by created_at asc, id asc
  loop
    if r.tipo = 'CERTIFICADO_SALIDA' then
      update public.tms_calidad_tareas
      set folio_tarea = 'CAL-SAL-' || lpad(nextval('public.seq_calidad_folio_salida')::text, 4, '0')
      where id = r.id;
    else
      update public.tms_calidad_tareas
      set folio_tarea = 'CAL-ING-' || lpad(nextval('public.seq_calidad_folio_ingreso')::text, 4, '0')
      where id = r.id;
    end if;
  end loop;

  for r in
    select id
    from public.tms_calidad_asignaciones
    where folio_tarea is null or btrim(folio_tarea) = ''
    order by created_at asc, id asc
  loop
    update public.tms_calidad_asignaciones
    set folio_tarea = 'CAL-ASG-' || lpad(nextval('public.seq_calidad_folio_asignacion')::text, 4, '0')
    where id = r.id;
  end loop;
end $$;

create unique index if not exists idx_tms_calidad_tareas_folio_tarea
  on public.tms_calidad_tareas (folio_tarea)
  where folio_tarea is not null;

create unique index if not exists idx_tms_calidad_asignaciones_folio_tarea
  on public.tms_calidad_asignaciones (folio_tarea)
  where folio_tarea is not null;
