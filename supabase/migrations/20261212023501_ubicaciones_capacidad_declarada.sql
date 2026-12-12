-- Espacio rectangular declarado por operador; no crea reservas ni ajusta stock.
create table public.wms_ubicacion_capacidad_declarada (
  id uuid primary key,
  ubicacion_id uuid not null references public.wms_ubicaciones_maestras(id),
  verificacion_id uuid not null references public.wms_ubicacion_verificaciones(id),
  largo_libre_cm numeric(10,2) not null check (largo_libre_cm > 0 and largo_libre_cm <= 1000000),
  ancho_libre_cm numeric(10,2) not null check (ancho_libre_cm > 0 and ancho_libre_cm <= 1000000),
  alto_libre_cm numeric(10,2) not null check (alto_libre_cm > 0 and alto_libre_cm <= 1000000),
  peso_libre_kg numeric(10,2) check (peso_libre_kg > 0 and peso_libre_kg <= 1000000),
  vigente_hasta timestamptz not null,
  nota text not null check (char_length(btrim(nota)) between 1 and 2000),
  revision bigint not null check (revision > 0),
  solicitud jsonb not null,
  creado_por uuid not null,
  creado_en timestamptz not null default now(),
  unique (ubicacion_id,revision)
);
create index wms_capacidad_declarada_ubicacion_idx on public.wms_ubicacion_capacidad_declarada (ubicacion_id,revision desc);
alter table public.wms_ubicacion_capacidad_declarada enable row level security;
revoke all on public.wms_ubicacion_capacidad_declarada from public, anon, authenticated;
grant select on public.wms_ubicacion_capacidad_declarada to authenticated;
create policy ubicacion_capacidad_manager_select on public.wms_ubicacion_capacidad_declarada for select to authenticated using ((select public.usuario_tiene_algun_permiso(array['manage_locations'])));

create function public.ubicaciones_registrar_capacidad(p_ubicacion_id uuid, p_base_revision bigint, p_datos jsonb, p_request_id uuid, p_expected_actor uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := auth.uid(); v_revision bigint; v_use text; v_active boolean; v_verify uuid; v_until timestamptz;
  v_request jsonb; v_existing public.wms_ubicacion_capacidad_declarada%rowtype; v_row public.wms_ubicacion_capacidad_declarada%rowtype;
begin
  if v_actor is null or v_actor is distinct from p_expected_actor or not coalesce(public.usuario_tiene_algun_permiso(array['manage_locations']),false) then raise exception 'Sin permiso para gestionar ubicaciones' using errcode = '42501'; end if;
  if p_ubicacion_id is null or p_request_id is null or p_base_revision is null or p_base_revision < 0 or jsonb_typeof(p_datos) is distinct from 'object' or octet_length(p_datos::text) > 5000 then raise exception 'Datos inválidos' using errcode = '22023'; end if;
  v_request := jsonb_build_object('ubicacion_id',p_ubicacion_id,'base_revision',p_base_revision,'datos',p_datos);
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_actor::text || ':' || p_request_id::text,0));
  select * into v_existing from public.wms_ubicacion_capacidad_declarada where id = p_request_id;
  if found then
    if v_existing.creado_por <> v_actor or v_existing.solicitud <> v_request then raise exception 'Identificador de operación reutilizado' using errcode = '22023'; end if;
    return jsonb_build_object('id',v_existing.id,'revision',v_existing.revision);
  end if;
  select tipo_uso,activo into v_use,v_active from public.wms_ubicaciones_maestras where id = p_ubicacion_id for update;
  if not found then raise exception 'Ubicación no encontrada' using errcode = 'P0002'; end if;
  if not v_active or v_use is distinct from 'GENERAL' then raise exception 'Posición especial o inactiva requiere su flujo autorizado' using errcode = '42501'; end if;
  select coalesce(max(revision),0) into v_revision from public.wms_ubicacion_capacidad_declarada where ubicacion_id = p_ubicacion_id;
  if v_revision <> p_base_revision then raise exception 'Conflicto: la capacidad fue actualizada; recarga' using errcode = '40001'; end if;
  v_verify := nullif(p_datos->>'verificacion_id','')::uuid;
  v_until := nullif(p_datos->>'vigente_hasta','')::timestamptz;
  if v_until is null or v_until <= clock_timestamp() then raise exception 'La vigencia debe ser futura' using errcode = '22023'; end if;
  if v_verify is null or not exists (select 1 from public.wms_ubicacion_verificaciones v where v.id = v_verify and v.ubicacion_id = p_ubicacion_id and v.alcance = 'COMPLETA_DECLARADA' and v.resultado = 'SIN_DIFERENCIAS') then raise exception 'Se requiere verificación completa declarada sin diferencias de esta posición' using errcode = '22023'; end if;
  insert into public.wms_ubicacion_capacidad_declarada(id,ubicacion_id,verificacion_id,largo_libre_cm,ancho_libre_cm,alto_libre_cm,peso_libre_kg,vigente_hasta,nota,revision,solicitud,creado_por,creado_en)
  values (p_request_id,p_ubicacion_id,v_verify,(p_datos->>'largo_libre_cm')::numeric,(p_datos->>'ancho_libre_cm')::numeric,(p_datos->>'alto_libre_cm')::numeric,nullif(p_datos->>'peso_libre_kg','')::numeric,v_until,btrim(p_datos->>'nota'),v_revision + 1,v_request,v_actor,clock_timestamp()) returning * into v_row;
  return jsonb_build_object('id',v_row.id,'revision',v_row.revision);
end; $$;
revoke all on function public.ubicaciones_registrar_capacidad(uuid,bigint,jsonb,uuid,uuid) from public, anon, authenticated;
grant execute on function public.ubicaciones_registrar_capacidad(uuid,bigint,jsonb,uuid,uuid) to authenticated;

create view public.wms_ubicacion_capacidad_actual with (security_invoker = true, security_barrier = true) as
select distinct on (ubicacion_id) id, ubicacion_id, verificacion_id, largo_libre_cm, ancho_libre_cm, alto_libre_cm, peso_libre_kg, vigente_hasta, nota, revision, creado_por, creado_en,
       (vigente_hasta > now()) as vigencia_declarada
from public.wms_ubicacion_capacidad_declarada order by ubicacion_id, revision desc;
revoke all on public.wms_ubicacion_capacidad_actual from public, anon, authenticated;
grant select on public.wms_ubicacion_capacidad_actual to authenticated;
comment on view public.wms_ubicacion_capacidad_actual is 'Capacidad declarada por operador; vigencia es documental y no reserva ni confirma disponibilidad física.';
