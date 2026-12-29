-- Exclusivamente Postgres aislado, datos sintéticos y contratos mínimos.
create schema extensions;
create extension pgcrypto with schema extensions;
create schema auth;
create role anon; create role authenticated; create role service_role;
create function auth.uid() returns uuid language sql stable as $$ select '00000000-0000-4000-8000-000000000001'::uuid $$;
create function public._rendicion_app_contexto() returns table(usuario_id uuid,tecnico_id uuid) language plpgsql as $$
begin
  if current_setting('qa.permitir',true) is distinct from 'si' then raise exception 'Sin permiso' using errcode='42501'; end if;
  return query select '10000000-0000-4000-8000-000000000001'::uuid, '20000000-0000-4000-8000-000000000001'::uuid;
end $$;
create table public.rendicion_public_links(id uuid default gen_random_uuid(), token_hash text, activo boolean, es_app boolean);
insert into public.rendicion_public_links(token_hash,activo,es_app) values(repeat('a',64),true,true);
create table public.rendiciones(id uuid primary key default gen_random_uuid(), folio bigint generated always as identity, creado_por_usuario_id uuid, estado text default 'Pendiente completar',total numeric default 0,fecha_rendicion date default current_date,created_at timestamptz default now());
create table public.tms_postventa_tickets(id uuid primary key,numero text,cliente text);
insert into public.tms_postventa_tickets values ('30000000-0000-4000-8000-000000000001','TKT-QA','Cliente QA');
create table public.postventa_rendicion_vinculos(ticket_id uuid,rendicion_id uuid,creado_por uuid,unique(ticket_id,rendicion_id));
create table public.rendicion_categorias(codigo text primary key,nombre text);
create table public.rendicion_subcategorias(codigo text primary key,nombre text);
create table public.rendicion_categoria_subcategoria(categoria_codigo text,subcategoria_codigo text);
insert into public.rendicion_categorias values ('qa','QA');
insert into public.rendicion_subcategorias values ('transporte','Transporte');
insert into public.rendicion_categoria_subcategoria values ('qa','transporte');
create table public.rendicion_items(id uuid default gen_random_uuid(),rendicion_id uuid,orden integer constraint rendicion_items_orden_check check (orden between 1 and 15),fecha date,categoria_codigo text,subcategoria_codigo text,categoria_nombre text,subcategoria_nombre text,descripcion text,monto numeric,tipo_documento text,numero_documento text,unique (rendicion_id,orden));
create function public.crear_rendicion_publica(text,text,jsonb,text) returns jsonb language plpgsql as $$
declare r uuid; i uuid;
begin
 insert into public.rendiciones default values returning id into r;
 insert into public.rendicion_items(rendicion_id,orden,descripcion,monto) values(r,1,'Prueba',1000) returning id into i;
 return jsonb_build_object('id',r,'items',jsonb_build_array(jsonb_build_object('id',i,'client_id','uno')));
end $$;
