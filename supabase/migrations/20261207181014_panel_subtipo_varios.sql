-- El subtipo de Varios es distinto de la clasificación de productos tipo_nv.
alter table public.tms_operaciones add column if not exists varios_tipo text;
alter table public.tms_operaciones add constraint tms_operaciones_varios_tipo_check
  check (varios_tipo is null or varios_tipo in ('N.V ANTICIPADA', 'DEMO', 'REGALO', 'BOLETA', 'GUÍA SALIDA'));

do $migration$
declare
  definition text := pg_get_functiondef('public.guardar_nv(jsonb)'::regprocedure);
  updated text;
begin
  if position('numero_envio, tipo_nv, origen' in definition) = 0
     or position($old$p->>'tipoNv', 'cco'$old$ in definition) = 0 then
    raise exception 'guardar_nv no coincide con el contrato revisado';
  end if;
  updated := replace(definition, 'numero_envio, tipo_nv, origen', 'numero_envio, tipo_nv, varios_tipo, origen');
  updated := replace(updated, $old$p->>'tipoNv', 'cco'$old$,
    $new$p->>'tipoNv', case when v_canal = 'varios' then nullif(p->>'variosTipo', '') end, 'cco'$new$);
  execute updated;
end
$migration$;

do $migration$
declare
  definition text := pg_get_viewdef('public.tms_operaciones_vigentes'::regclass, true);
  updated text;
begin
  updated := replace(definition, E'AS tipo_nv\n   FROM ranked',
    E'AS tipo_nv,\n    (SELECT o.varios_tipo FROM public.tms_operaciones o WHERE o.id = ranked.id) AS varios_tipo\n   FROM ranked');
  if updated = definition then raise exception 'Vista de operaciones no coincide con el contrato revisado'; end if;
  execute 'create or replace view public.tms_operaciones_vigentes with (security_invoker = true) as ' || updated;
end
$migration$;
