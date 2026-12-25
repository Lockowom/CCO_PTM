// El servidor valida independientemente la cuenta autenticada y el rol vigente.
export function puedeVerCorreosPostventa(user) {
  return user?.rol === 'ADMIN' && String(user?.email || '').trim().toLowerCase() === 'admin@sistema.com';
}
