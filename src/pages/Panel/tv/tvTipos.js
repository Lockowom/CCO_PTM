export const TIPO_SIN_CLASIFICAR = 'Sin clasificar';
export const tipoDeNv = (nv) => nv.tipoNv || TIPO_SIN_CLASIFICAR;
export const filtrarTipoNv = (nvs, tipo) =>
  tipo === 'Todos' ? nvs : nvs.filter((nv) => tipoDeNv(nv) === tipo);
export const resumirTiposNv = (nvs, tipos) =>
  tipos.map((tipo) => ({ tipo, cantidad: nvs.filter((nv) => tipoDeNv(nv) === tipo).length }));
