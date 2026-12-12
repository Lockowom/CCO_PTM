-- Geometría declarada por un usuario; no acredita ocupación ni disponibilidad.
create table public.wms_ubicacion_geometria_registro (
  id uuid primary key default gen_random_uuid(),
  ubicacion_id uuid not null references public.wms_ubicaciones_maestras(id),
  zona text not null check (zona = upper(btrim(zona)) and char_length(zona) between 1 and 100),
  x_cm numeric(12,2) not null check (x_cm between -1000000 and 1000000),
  y_cm numeric(12,2) not null check (y_cm between -1000000 and 1000000),
  z_cm numeric(12,2) not null check (z_cm between -1000000 and 1000000),
  largo_cm numeric(10,2) not null check (largo_cm > 0 and largo_cm <= 1000000),
  ancho_cm numeric(10,2) not null check (ancho_cm > 0 and ancho_cm <= 1000000),
  alto_cm numeric(10,2) not null check (alto_cm > 0 and alto_cm <= 1000000),
  giro_grados numeric(5,1) not null default 0 check (giro_grados between -180 and 180),
  nota text not null check (char_length(btrim(nota)) between 1 and 1000),
  revision bigint not null check (revision > 0),
  solicitud jsonb not null,
  creado_por uuid not null default auth.uid() check (creado_por = auth.uid()),
  creado_en timestamptz not null default now(),
  unique (ubicacion_id, revision)
);
create index wms_ubicacion_geometria_historial_idx on public.wms_ubicacion_geometria_registro (ubicacion_id, revision desc);
alter table public.wms_ubicacion_geometria_registro enable row level security;
revoke all on public.wms_ubicacion_geometria_registro from public, anon, authenticated;
grant select on public.wms_ubicacion_geometria_registro to authenticated;
create policy geometria_ubicacion_view on public.wms_ubicacion_geometria_registro for select to authenticated
  using ((select public.usuario_tiene_algun_permiso(array['view_locations','manage_locations'])));

-- La función gobierna revisión y bitácora en la misma transacción.
create function public.ubicaciones_registrar_geometria(p_ubicacion_id uuid, p_base_revision bigint, p_datos jsonb, p_request_id uuid, p_expected_actor uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := auth.uid(); v_actual bigint; v_existing public.wms_ubicacion_geometria_registro%rowtype;
  v_input jsonb; v_row public.wms_ubicacion_geometria_registro%rowtype;
begin
  if v_actor is null or v_actor is distinct from p_expected_actor or not coalesce(public.usuario_tiene_algun_permiso(array['manage_locations']), false) then raise exception 'Sin permiso para gestionar ubicaciones' using errcode = '42501'; end if;
  if p_ubicacion_id is null or p_request_id is null or p_base_revision is null or p_base_revision < 0 or jsonb_typeof(p_datos) is distinct from 'object' or octet_length(p_datos::text) > 5000 then raise exception 'Datos inválidos' using errcode = '22023'; end if;
  v_input := jsonb_build_object('ubicacion_id',p_ubicacion_id,'base_revision',p_base_revision,'datos',p_datos);
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_actor::text || ':' || p_request_id::text, 0));
  select * into v_existing from public.wms_ubicacion_geometria_registro where id = p_request_id;
  if found then
    if v_existing.creado_por <> v_actor or v_existing.solicitud <> v_input then raise exception 'Identificador de operación reutilizado' using errcode = '22023'; end if;
    return jsonb_build_object('id',v_existing.id,'revision',v_existing.revision);
  end if;
  perform 1 from public.wms_ubicaciones_maestras where id = p_ubicacion_id for update;
  if not found then raise exception 'Ubicación no encontrada' using errcode = 'P0002'; end if;
  select coalesce(max(revision),0) into v_actual from public.wms_ubicacion_geometria_registro where ubicacion_id = p_ubicacion_id;
  if v_actual <> p_base_revision then raise exception 'Conflicto: la geometría cambió; recarga antes de guardar' using errcode = '40001'; end if;
  insert into public.wms_ubicacion_geometria_registro (id,ubicacion_id,zona,x_cm,y_cm,z_cm,largo_cm,ancho_cm,alto_cm,giro_grados,nota,revision,solicitud,creado_por,creado_en)
  values (p_request_id,p_ubicacion_id,upper(btrim(p_datos->>'zona')),(p_datos->>'x_cm')::numeric,(p_datos->>'y_cm')::numeric,(p_datos->>'z_cm')::numeric,(p_datos->>'largo_cm')::numeric,(p_datos->>'ancho_cm')::numeric,(p_datos->>'alto_cm')::numeric,(p_datos->>'giro_grados')::numeric,btrim(p_datos->>'nota'),v_actual + 1,v_input,v_actor,clock_timestamp()) returning * into v_row;
  return jsonb_build_object('id',v_row.id,'revision',v_row.revision);
end; $$;
revoke all on function public.ubicaciones_registrar_geometria(uuid,bigint,jsonb,uuid,uuid) from public, anon, authenticated;
grant execute on function public.ubicaciones_registrar_geometria(uuid,bigint,jsonb,uuid,uuid) to authenticated;

-- RLS de tabla subyacente aplica al lector; no usa un propietario privilegiado.
create view public.wms_ubicacion_geometria_actual with (security_invoker = true, security_barrier = true) as
select distinct on (ubicacion_id) id, ubicacion_id, zona, x_cm, y_cm, z_cm, largo_cm, ancho_cm, alto_cm, giro_grados, nota, revision, creado_por, creado_en
from public.wms_ubicacion_geometria_registro order by ubicacion_id, revision desc;
revoke all on public.wms_ubicacion_geometria_actual from public, anon, authenticated;
grant select on public.wms_ubicacion_geometria_actual to authenticated;
comment on view public.wms_ubicacion_geometria_actual is 'Última geometría declarada, no certifica geometría física ni espacio disponible.';
