-- Fixture sintético para Postgres aislado; no ejecutar en producción.
-- Simula el esquema mínimo que usa 20261225120000_rendiciones_apk.sql.
create extension if not exists pgcrypto;
create schema if not exists extensions;
-- La migración llama extensions.gen_random_bytes / digest.
create function extensions.gen_random_bytes(int) returns bytea language sql as $$select public.gen_random_bytes($1)$$;
create function extensions.digest(bytea, text) returns bytea language sql as $$select public.digest($1,$2)$$;
create role anon; create role authenticated; create role service_role bypassrls;
create schema auth; create schema storage; create schema iam;
grant usage on schema public,auth,storage,extensions to authenticated,service_role;
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.uid',true),'')::uuid$$;
create function public.usuario_tiene_algun_permiso(text[]) returns boolean language sql stable as $$select coalesce(current_setting('test.perm',true),'off')='on'$$;

create table public.tms_permisos(id text primary key,nombre text,modulo text);
create table iam.permissions(codigo text primary key,recurso text,accion text,descripcion text,grupo text,es_sistema boolean);
create table public.tms_usuarios(id uuid primary key,auth_uid uuid,nombre text,email text,activo boolean);
insert into public.tms_usuarios values
 ('10000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001','Cesar Tapia','cesar@example.invalid',true),
 ('10000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000002','Sin Vinculo','otro@example.invalid',true),
 ('10000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000003','Lucas Toloza','lucas@example.invalid',true);
create table public.tms_postventa_tecnicos(id uuid primary key default gen_random_uuid(),nombre text unique,activo boolean default true,orden int default 0);
insert into public.tms_postventa_tecnicos(id,nombre,orden) values
 ('20000000-0000-4000-8000-000000000001','Cesar Tapia',1),
 ('20000000-0000-4000-8000-000000000002','Lucas Toloza',2),
 ('20000000-0000-4000-8000-000000000099','Sin Asignar',99);
create table public.rendicion_public_links(id uuid primary key default gen_random_uuid(),nombre text,token_hash text unique,activo boolean default true,expires_at timestamptz,max_submissions int,submissions_count int default 0,es_public_default boolean default false);
create table public.rendicion_categorias(codigo text primary key,nombre text,activo boolean default true);
create table public.rendicion_subcategorias(codigo text primary key,nombre text,activo boolean default true);
create table public.rendicion_categoria_subcategoria(categoria_codigo text,subcategoria_codigo text);
insert into public.rendicion_categorias values ('operaciones','Operaciones',true);
insert into public.rendicion_subcategorias values ('combustible','Combustible',true);
insert into public.rendicion_categoria_subcategoria values ('operaciones','combustible');
create table public.rendiciones(id uuid primary key default gen_random_uuid(),folio bigint generated always as identity,public_link_id uuid,view_token_hash text,fecha_rendicion date default current_date,solicitante_tecnico_id uuid,solicitante_tecnico_nombre text,estado text default 'Pendiente completar',total numeric default 0,created_ip text,created_at timestamptz default now(),centro_costo_id uuid,tipo_fondo text,responsable_rut text,direccion_area text,unidad text,tecnico text,detalle text,fondo_por_rendir numeric);
create table public.rendicion_items(id uuid primary key default gen_random_uuid(),rendicion_id uuid references public.rendiciones(id) on delete cascade,orden int,descripcion text,monto numeric);
create table public.rendicion_fotos(id uuid primary key default gen_random_uuid(),rendicion_id uuid,item_id uuid,storage_path text unique,mime_type text,bytes int,created_at timestamptz default now());
create function public.rendicion_cabecera_completa(r public.rendiciones) returns boolean language sql immutable as $$select r.centro_costo_id is not null$$;
-- Stub de crear_rendicion_publica: conserva contrato (link activo, técnico, ítems).
create function public.crear_rendicion_publica(p_link_hash text,p_view_hash text,p_payload jsonb,p_ip text default null)
returns jsonb language plpgsql security definer set search_path=public as $$
declare v_link public.rendicion_public_links; v_t public.tms_postventa_tecnicos; v_r public.rendiciones; v_item jsonb; v_items jsonb:='[]'; v_id uuid; v_o int:=0;
begin
  select * into v_link from public.rendicion_public_links where token_hash=p_link_hash;
  if v_link.id is null or not v_link.activo then raise exception 'El enlace no existe, expiro o fue desactivado'; end if;
  select * into v_t from public.tms_postventa_tecnicos where id=nullif(p_payload->>'solicitante_tecnico_id','')::uuid and activo;
  if v_t.id is null then raise exception 'Tecnico no registrado en Postventa'; end if;
  if jsonb_array_length(coalesce(p_payload->'items','[]'))<1 then raise exception 'La rendicion debe tener entre 1 y 15 gastos'; end if;
  insert into public.rendiciones(public_link_id,view_token_hash,solicitante_tecnico_id,solicitante_tecnico_nombre) values(v_link.id,p_view_hash,v_t.id,v_t.nombre) returning * into v_r;
  for v_item in select * from jsonb_array_elements(p_payload->'items') loop
    v_o:=v_o+1;
    insert into public.rendicion_items(rendicion_id,orden,descripcion,monto) values(v_r.id,v_o,v_item->>'descripcion',(v_item->>'monto')::numeric) returning id into v_id;
    v_items:=v_items||jsonb_build_array(jsonb_build_object('client_id',v_item->>'client_id','id',v_id));
  end loop;
  return jsonb_build_object('id',v_r.id,'folio','REN-'||v_r.folio,'items',v_items,'tecnico',v_t.nombre);
end $$;
create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text,metadata jsonb);
alter table storage.objects enable row level security;
grant select,insert on storage.objects to authenticated;
