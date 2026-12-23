-- Solo para una base Postgres local vacía. IAM simulado, no usar en producción.
create role anon; create role authenticated;
create schema auth; create schema authz; create schema private;
create function auth.uid() returns uuid language sql stable as $$ select case when current_setting('test.session',true)='on' then (case when current_setting('test.other',true)='on' then '00000000-0000-4000-8000-000000000002' else '00000000-0000-4000-8000-000000000001' end)::uuid else null end $$;
create table auth.users(id uuid primary key,email text not null);
insert into auth.users values ('00000000-0000-4000-8000-000000000001','admin@sistema.com');
insert into auth.users values ('00000000-0000-4000-8000-000000000002','otro-admin@example.invalid');
create function private.is_admin() returns boolean language sql stable as $$ select coalesce(current_setting('test.admin',true),'off')='on' $$;
create function public.usuario_tiene_algun_permiso(text[]) returns boolean language sql stable as $$ select coalesce(current_setting('test.perm',true),'off')='on' $$;
create function authz.apply_surface_override(text,text,boolean) returns boolean language sql stable as $$ select $3 and coalesce(current_setting('test.deny',true),'off')<>'on' $$;
create function authz.operaciones_lectura_panel() returns boolean language sql stable as $$ select coalesce(current_setting('test.perm',true),'off')='on' $$;
create function authz.operaciones_lectura_total() returns boolean language sql stable as $$ select false $$;
create function authz.operaciones_centros_lectura() returns text[] language sql stable as $$ select array['1-06'] $$;
create table public.tms_operaciones(id bigint primary key,nv_ptm bigint,nv_orange text,nv_farmapack text,varios text,cliente text,centro_costo text,estado text,fecha_compromiso date,shipping_subestado text,fecha_estado timestamptz,fecha_aprobacion_real date,fecha_aprobacion date,created_at timestamptz);
create table public.tms_nv_bitacora(id bigint primary key,operacion_id bigint,accion text,estado_anterior text,estado_nuevo text,ts timestamptz,exito boolean,operador text);
insert into public.tms_operaciones(id,nv_ptm,cliente,centro_costo,estado,fecha_compromiso,created_at) values
 (1,100,'A','1-06','En Proceso',(now() at time zone 'America/Santiago')::date-1,now()),
 (2,101,'B','1-06','Shipping',(now() at time zone 'America/Santiago')::date,now()),
 (3,102,'C','1-07','En Proceso',(now() at time zone 'America/Santiago')::date+1,now()),
 (4,103,'D','1-06','En Ruta',null,now()),
 (5,100,'A restringido','1-07','Shipping',null,now()+interval '1 day');
insert into public.tms_nv_bitacora values
 (1,1,'create',null,'En Proceso',now(),true,'Operador'),
 (2,2,'estado','En Proceso','Shipping',now(),true,'Operador'),
 (3,2,'estado','En Proceso','Shipping',now(),true,'Operador'),
 (4,4,'estado','En Proceso','Shipping',now(),true,'Operador'),
 (5,3,'create',null,'En Proceso',now(),true,'Operador'),
 (6,1,'create',null,'En Proceso',now(),true,'Histórico'),
 (7,1,'create',null,'En Proceso',now(),false,'Operador'),
 (8,1,'create',null,'En Proceso',now()-interval '3 days',true,'Operador'),
 (9,1,'estado','Shipping','En Proceso',now(),true,'Operador');
