-- Corrige las columnas de fecha en dos jobs semanales de pg_cron que fallaban
-- silenciosamente:
--   * cleanup-accesos-90d: tms_accesos usa `fecha` (no `created_at`).
--   * cleanup-nv-eliminadas-60d: tms_nv_eliminadas usa `fecha_eliminacion` (no `deleted_at`).

begin;

do $$
begin
  if exists (select 1 from cron.job where jobname = 'cleanup-accesos-90d') then
    perform cron.unschedule('cleanup-accesos-90d');
  end if;
  perform cron.schedule(
    'cleanup-accesos-90d',
    '0 3 * * 0',
    $job$DELETE FROM public.tms_accesos WHERE fecha < NOW() - INTERVAL '90 days'$job$
  );

  if exists (select 1 from cron.job where jobname = 'cleanup-nv-eliminadas-60d') then
    perform cron.unschedule('cleanup-nv-eliminadas-60d');
  end if;
  perform cron.schedule(
    'cleanup-nv-eliminadas-60d',
    '5 3 * * 0',
    $job$DELETE FROM public.tms_nv_eliminadas WHERE fecha_eliminacion < NOW() - INTERVAL '60 days'$job$
  );
end $$;

commit;
