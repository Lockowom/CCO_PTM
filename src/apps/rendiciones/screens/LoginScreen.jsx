import { useState } from 'react';
import { KeyRound } from 'lucide-react';
import { supabase } from '../../../supabase';
import { verificarTOTP } from '../../../services/securityService';
import { friendlyError } from '../rendicionesAppService';
import { APP_VERSION } from '../otaUpdater';

function LoginCard({ subtitle, children }) {
  return (
    <main className="ra-login-page">
      <section className="ra-login-card">
        <div className="ra-login-hero">
          <div className="ra-brand-badge ra-brand-badge-lg" aria-hidden="true">
            ✓
          </div>
        </div>
        <div className="ra-login-body">
          <h1>CCO Rendiciones</h1>
          <p className="ra-login-sub">{subtitle}</p>
          {children}
          <p className="ra-login-foot">Acceso seguro CCO · v{APP_VERSION}</p>
        </div>
      </section>
    </main>
  );
}

export default function LoginScreen({ online }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (event) => {
    event.preventDefault();
    if (!email.trim() || !password) return setError('Ingresa tu correo y contraseña de CCO.');
    setBusy(true);
    setError('');
    try {
      const { error: authError } = await supabase.auth.signInWithPassword({
        email: email.trim().toLowerCase(),
        password
      });
      if (authError) throw authError;
    } catch (e) {
      setError(friendlyError(e));
      setBusy(false);
    }
  };

  return (
    <LoginCard subtitle="Ingresa con tu cuenta de CCO">
      <form onSubmit={submit} className="ra-form" noValidate>
        <label className="ra-upper">
          <span>Correo electrónico</span>
          <input
            type="email"
            autoComplete="username"
            inputMode="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="nombre@empresa.cl"
          />
        </label>
        <label className="ra-upper">
          <span>Contraseña</span>
          <input
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="••••••••"
          />
        </label>
        {error && <p className="ra-error">{error}</p>}
        {!online && <p className="ra-error">Necesitas internet para ingresar.</p>}
        <button className="ra-btn ra-btn-full" disabled={busy || !online}>
          {busy ? 'Iniciando sesión…' : 'Iniciar sesión →'}
        </button>
      </form>
    </LoginCard>
  );
}

/** Segundo factor (TOTP) para usuarios que lo activaron en CCO. */
export function MfaScreen({ factorId, online, onVerified, onCancel }) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (event) => {
    event.preventDefault();
    if (code.length < 6) return setError('Ingresa el código de 6 dígitos.');
    setBusy(true);
    setError('');
    try {
      await verificarTOTP(factorId, code);
      onVerified();
    } catch {
      setError('Código incorrecto. Intenta de nuevo.');
      setBusy(false);
    }
  };

  return (
    <LoginCard subtitle="Ingresa el código de 6 dígitos de tu app autenticadora.">
      <form onSubmit={submit} className="ra-form" noValidate>
        <label className="ra-upper">
          <span>
            <KeyRound size={14} /> Código de verificación
          </span>
          <input
            autoFocus
            inputMode="numeric"
            autoComplete="one-time-code"
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
            placeholder="000000"
          />
        </label>
        {error && <p className="ra-error">{error}</p>}
        <button className="ra-btn ra-btn-full" disabled={busy || !online}>
          {busy ? 'Verificando…' : 'Verificar'}
        </button>
        <button type="button" className="ra-btn ra-btn-ghost ra-btn-full" onClick={onCancel}>
          Cancelar
        </button>
      </form>
    </LoginCard>
  );
}
