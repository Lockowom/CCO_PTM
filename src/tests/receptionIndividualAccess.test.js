import { describe, expect, it } from 'vitest';
import { puedeAccederRuta } from '../constants/permissions';
import { resolveAccessV2 } from '../domain/access/resolverV2';

describe('Permiso individual de edición de recepciones', () => {
  it('abre importación y nacional, sin abrir cubicaje', () => {
    const user = { rol: 'SUPERVISOR', es_admin_delegado: false };
    const has = (permission) => permission === 'edit_reception';
    expect(puedeAccederRuta('/inbound/reception', user, has)).toBe(true);
    expect(puedeAccederRuta('/inbound/reception-nacional', user, has)).toBe(true);
    expect(puedeAccederRuta('/inbound/cubing', user, has)).toBe(false);
    const screens = resolveAccessV2({ perms: ['edit_reception'] }).screens;
    expect(screens.find((screen) => screen.id === 'inbound.reception').allow).toBe(true);
    expect(screens.find((screen) => screen.id === 'inbound.reception-nacional').allow).toBe(true);
    expect(screens.find((screen) => screen.id === 'inbound.cubing').allow).toBe(false);
  });
});
