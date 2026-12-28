-- Corrección integral del correlativo de tickets de Post-Venta:
--   1) Renumera atómicamente los tickets existentes en orden cronológico por año
--      (TKT-2026-001, TKT-2026-002, ..., sin saltos como 019 -> 929) y asegura
--      también la continuidad del folio_tipo por prefijo y año (CAL-2026-001..).
--   2) Actualiza en la misma transacción todas las referencias de texto en
--      tms_calidad_acciones.ticket_postventa y tms_devoluciones.ticket_postventa.
--   3) Blindaje hacia adelante: siguiente_pv_numero() y pv_siguiente_folio_serie()
--      filtran estrictamente sufijos numéricos y el trigger de seguridad asigna
--      correlativo limpio si llega vacío.

begin;

-- 1) Renumeración atómica de tickets existentes (2 pasos para respetar UNIQUE(numero))
create temporary table _pv_renum_map on commit drop as
with ordered as (
  select
    t.id,
    t.numero as old_numero,
    t.folio_tipo as old_folio_tipo,
    extract(year from coalesce(t.fecha_apertura::timestamptz, t.created_at) at time zone 'America/Santiago')::int as anio,
    case
      when upper(coalesce(t.folio_tipo, '')) like 'CAL-%'
        or lower(coalesce(t.origen, '')) = 'calidad'
        or nullif(btrim(coalesce(t.accion_folio, '')), '') is not null
      then 'CAL'
      else public.pv_tipo_prefijo(t.tipo_solicitud)
    end as pref_tipo,
    t.created_at
  from public.tms_postventa_tickets t
)
select
  o.id,
  o.old_numero,
  'TKT-' || o.anio || '-' || public.pv_folio_num(
    row_number() over (partition by o.anio order by o.created_at asc, o.id asc)::int
  ) as new_numero,
  o.old_folio_tipo,
  o.pref_tipo || '-' || o.anio || '-' || public.pv_folio_num(
    row_number() over (partition by o.anio, o.pref_tipo order by o.created_at asc, o.id asc)::int
  ) as new_folio_tipo
from ordered o;

-- Paso A: liberar valores únicos actuales con prefijo temporal
update public.tms_postventa_tickets t
set numero = 'TMP-' || t.id::text,
    folio_tipo = 'TMP-' || t.id::text
from _pv_renum_map m
where t.id = m.id
  and (t.numero is distinct from m.new_numero or t.folio_tipo is distinct from m.new_folio_tipo);

-- Paso B: asignar los correlativos limpios definitivos
update public.tms_postventa_tickets t
set numero = m.new_numero,
    folio_tipo = m.new_folio_tipo
from _pv_renum_map m
where t.id = m.id
  and (t.numero is distinct from m.new_numero or t.folio_tipo is distinct from m.new_folio_tipo);

-- Paso C: sincronizar referencias de texto en Calidad y Devoluciones (usando temp para evitar colisiones)
update public.tms_calidad_acciones a
set ticket_postventa = 'TMP-' || m.id::text
from _pv_renum_map m
where a.ticket_postventa = m.old_numero
  and m.old_numero is distinct from m.new_numero;

update public.tms_calidad_acciones a
set ticket_postventa = m.new_numero
from _pv_renum_map m
where a.ticket_postventa = 'TMP-' || m.id::text;

update public.tms_devoluciones d
set ticket_postventa = 'TMP-' || m.id::text
from _pv_renum_map m
where d.ticket_postventa = m.old_numero
  and m.old_numero is distinct from m.new_numero;

update public.tms_devoluciones d
set ticket_postventa = m.new_numero
from _pv_renum_map m
where d.ticket_postventa = 'TMP-' || m.id::text;

-- 2) Blindar siguiente_pv_numero() para considerar únicamente sufijos numéricos válidos
create or replace function public.siguiente_pv_numero()
returns text
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
declare
  v_anio int := extract(year from (now() at time zone 'America/Santiago'))::int;
  v_pref text := 'TKT-' || v_anio || '-';
  v_n int;
begin
  select coalesce(max((split_part(numero, '-', 3))::int), 0)
  into v_n
  from public.tms_postventa_tickets
  where numero like v_pref || '%'
    and split_part(numero, '-', 3) ~ '^[0-9]+$';

  return v_pref || public.pv_folio_num(v_n + 1);
end;
$function$;

-- 3) Trigger de respaldo: si algún insert llega sin numero o folio_tipo, genera el siguiente correlativo
create or replace function public._trg_pv_ticket_correlativo_guard()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_anio int := extract(year from (now() at time zone 'America/Santiago'))::int;
  v_pref text := 'TKT-' || v_anio || '-';
  v_n int;
begin
  if nullif(btrim(coalesce(new.numero, '')), '') is null then
    perform pg_advisory_xact_lock(hashtext('pv_ticket_' || v_pref));
    select coalesce(max((split_part(numero, '-', 3))::int), 0)
    into v_n
    from public.tms_postventa_tickets
    where numero like v_pref || '%'
      and split_part(numero, '-', 3) ~ '^[0-9]+$';
    new.numero := v_pref || public.pv_folio_num(v_n + 1);
  end if;

  if nullif(btrim(coalesce(new.folio_tipo, '')), '') is null then
    if lower(coalesce(new.origen, '')) = 'calidad' or nullif(btrim(coalesce(new.accion_folio, '')), '') is not null then
      new.folio_tipo := public.pv_siguiente_folio_serie('CAL');
    else
      new.folio_tipo := public.pv_siguiente_folio_tipo(coalesce(new.tipo_solicitud, 'Otro'));
    end if;
  end if;

  return new;
end;
$function$;

revoke all on function public._trg_pv_ticket_correlativo_guard() from public, anon, authenticated;

drop trigger if exists trg_pv_ticket_correlativo_guard on public.tms_postventa_tickets;
create trigger trg_pv_ticket_correlativo_guard
before insert on public.tms_postventa_tickets
for each row execute function public._trg_pv_ticket_correlativo_guard();

commit;
