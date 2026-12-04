-- Clasificación opcional para registros históricos; obligatoria en nuevas N.V.
alter table public.tms_operaciones add column if not exists tipo_nv text;
alter table public.tms_operaciones add constraint tms_operaciones_tipo_nv_check
  check (tipo_nv is null or tipo_nv in ('N.V Mobiliario - Ortopédicos', 'N.V Ortopedia', 'N.V Mobiliario'));

-- Actualiza el contrato desplegado sin reemplazar su lógica IAM ni concurrencia.
do $migration$
declare
  definition text := pg_get_functiondef('public.guardar_nv(jsonb)'::regprocedure);
  updated text;
begin
  if position('-- CREATE - contrato: id = null, version = null.' in definition) = 0
     or position('factura, guia, bultos, valor_factura, numero_envio, origen' in definition) = 0
     or position($old$nullif(p->>'numeroEnvio', ''), 'cco'$old$ in definition) = 0 then
    raise exception 'guardar_nv no coincide con el contrato revisado';
  end if;
  updated := replace(definition, '-- CREATE - contrato: id = null, version = null.',
    '-- CREATE - contrato: id = null, version = null.' || chr(10) ||
    $code$    if coalesce(p->>'tipoNv', '') not in ('N.V Mobiliario - Ortopédicos', 'N.V Ortopedia', 'N.V Mobiliario') then
      return jsonb_build_object('ok', false, 'message', 'Selecciona el tipo de N.V.');
    end if;$code$);
  updated := replace(updated, 'factura, guia, bultos, valor_factura, numero_envio, origen',
    'factura, guia, bultos, valor_factura, numero_envio, tipo_nv, origen');
  updated := replace(updated, $old$nullif(p->>'numeroEnvio', ''), 'cco'$old$,
    $new$nullif(p->>'numeroEnvio', ''), p->>'tipoNv', 'cco'$new$);
  execute updated;
end
$migration$;

-- Se añade la columna al final, sin alterar las columnas existentes de la vista.
do $migration$
declare
  definition text := pg_get_viewdef('public.tms_operaciones_vigentes'::regclass, true);
  updated text;
begin
  updated := replace(definition, E'incidencia_reportada_por\n   FROM ranked',
    E'incidencia_reportada_por,\n    (SELECT o.tipo_nv FROM public.tms_operaciones o WHERE o.id = ranked.id) AS tipo_nv\n   FROM ranked');
  if updated = definition then raise exception 'Vista de operaciones no coincide con el contrato revisado'; end if;
  execute 'create or replace view public.tms_operaciones_vigentes with (security_invoker = true) as ' || updated;
end
$migration$;
