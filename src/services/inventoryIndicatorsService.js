import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '../supabase';

export const INVENTORY_INDICATORS_OWNER_UID = 'c12e2286-9619-445e-afe4-e9aefc51996c';

const throwIfError = (result) => {
  if (result.error) throw result.error;
  return result.data || [];
};

async function fetchInventoryIndicators() {
  const [kpiResult, quiebresResult, inmovilizadoResult, coberturaResult, fuentesResult] =
    await Promise.all([
      supabase.from('bi_inv_kpi_inventario_privado').select('*').maybeSingle(),
      supabase
        .from('bi_inv_quiebres_privado')
        .select(
          'sku_canonico,descripcion,grupo,clase_abc,disponible_operacional,ventas_12m,meses_sin_venta,en_quiebre'
        )
        .eq('en_quiebre', true)
        .order('ventas_12m', { ascending: false })
        .limit(25),
      supabase
        .from('bi_inv_inmovilizado_privado')
        .select(
          'sku_canonico,descripcion,grupo,stock_total,valor_total,ultima_venta,dias_sin_venta,estado_inmovilidad'
        )
        .order('valor_total', { ascending: false })
        .limit(25),
      supabase
        .from('bi_inv_cobertura_privado')
        .select(
          'sku_canonico,descripcion,disponible_operacional,ventas_12m,meses_cobertura,estado_cobertura'
        )
        .in('estado_cobertura', ['RIESGO', 'SOBRESTOCK'])
        .order('meses_cobertura', { ascending: false, nullsFirst: false })
        .limit(25),
      supabase
        .from('bi_inv_fuentes_estado_privado')
        .select('fuente,registros,ultima_actualizacion')
        .order('fuente')
    ]);

  if (kpiResult.error) throw kpiResult.error;

  return {
    authorized: Boolean(kpiResult.data),
    kpi: kpiResult.data,
    quiebres: throwIfError(quiebresResult),
    inmovilizado: throwIfError(inmovilizadoResult),
    cobertura: throwIfError(coberturaResult),
    fuentes: throwIfError(fuentesResult)
  };
}

export function useInventoryIndicators() {
  return useQuery({
    queryKey: ['inventory-private-indicators'],
    queryFn: fetchInventoryIndicators,
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false
  });
}

async function fetchSnapshotEstado() {
  const { data, error } = await supabase.rpc('bi_inv_snapshot_estado');
  if (error) throw error;
  return data;
}

export function useSnapshotEstado() {
  return useQuery({
    queryKey: ['inventory-private-snapshot-estado'],
    queryFn: fetchSnapshotEstado,
    staleTime: 60 * 1000,
    refetchOnWindowFocus: false
  });
}

export function useToggleSnapshotDiario() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (activo) => {
      const { data, error } = await supabase.rpc('bi_inv_snapshot_toggle', { p_activo: activo });
      if (error) throw error;
      return data;
    },
    onSuccess: (next) => {
      queryClient.setQueryData(['inventory-private-snapshot-estado'], next);
      queryClient.invalidateQueries({ queryKey: ['inventory-private-indicators'] });
    }
  });
}
