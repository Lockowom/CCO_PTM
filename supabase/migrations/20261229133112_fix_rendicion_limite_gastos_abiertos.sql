-- La APK admite 15 gastos por envío y hasta 50 por rendición abierta.
-- Esta restricción histórica de 15 impedía continuar después del gasto 15.
begin;
set local lock_timeout = '5s';
alter table public.rendicion_items
  drop constraint if exists rendicion_items_orden_check,
  add constraint rendicion_items_orden_check check (orden between 1 and 50);
commit;
