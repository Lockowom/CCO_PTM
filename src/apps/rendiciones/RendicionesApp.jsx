import { useCallback, useEffect, useState } from 'react';
import { Toaster, toast } from 'sonner';
import { supabase } from '../../supabase';
import { nivelAAL, factoresVerificados } from '../../services/securityService';
import { rendicionesApp, friendlyError, isAccessError } from './rendicionesAppService';
import {
  applyRendicionesUpdate,
  checkRendicionesOTA,
  initRendicionesOTA
} from './otaUpdater';
import RendicionesUpdateOverlay from './RendicionesUpdateOverlay';
import { useOnlineStatus } from './useOnlineStatus';
import LoginScreen, { MfaScreen } from './screens/LoginScreen';
import MisRendiciones from './screens/MisRendiciones';
import NuevaRendicion from './screens/NuevaRendicion';
import DetalleRendicion from './screens/DetalleRendicion';
import RendicionEnviada from './screens/RendicionEnviada';
import AdminPrivado from './screens/AdminPrivado';
import './rendicionesApp.css';

// mfa: undefined = sin revisar, null = no requiere, string = factorId pendiente.
async function pendingMfaFactor() {
  try {
    const aal = await nivelAAL();
    if (aal?.nextLevel === 'aal2' && aal?.currentLevel === 'aal1') {
      const factors = await factoresVerificados();
      return factors[0]?.id || null;
    }
  } catch {
    /* Igual que CCO web: si no se puede consultar el nivel, se continúa. */
  }
  return null;
}

export default function RendicionesApp() {
  const online = useOnlineStatus();
  const [session, setSession] = useState(undefined);
  const [mfa, setMfa] = useState(undefined);
  const [context, setContext] = useState(null);
  const [contextError, setContextError] = useState('');
  const [openRendiciones, setOpenRendiciones] = useState([]);
  const [screen, setScreen] = useState({ name: 'lista' });
  const [otaStatus, setOtaStatus] = useState(null);

  useEffect(() => {
    initRendicionesOTA(setOtaStatus);
  }, []);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session || null));
    const { data } = supabase.auth.onAuthStateChange((_event, next) => setSession(next || null));
    return () => data.subscription.unsubscribe();
  }, []);

  const userId = session?.user?.id;
  useEffect(() => {
    let alive = true;
    setMfa(undefined);
    if (userId) pendingMfaFactor().then((factor) => alive && setMfa(factor));
    return () => {
      alive = false;
    };
  }, [userId]);

  const logout = useCallback(async () => {
    await supabase.auth.signOut();
    setContext(null);
    setContextError('');
    setOpenRendiciones([]);
    setScreen({ name: 'lista' });
  }, []);

  const refreshOpenRendiciones = useCallback(async () => {
    try {
      const list = await rendicionesApp.misRendiciones(50);
      setOpenRendiciones((Array.isArray(list) ? list : []).filter((r) => r.estado === 'Abierta'));
    } catch {
      /* no bloquea */
    }
  }, []);

  const loadContext = useCallback(async () => {
    setContextError('');
    try {
      setContext(await rendicionesApp.bootstrap());
      refreshOpenRendiciones();
    } catch (error) {
      if (isAccessError(error)) {
        toast.error(friendlyError(error));
        await logout();
      } else {
        setContextError(friendlyError(error));
      }
    }
  }, [logout, refreshOpenRendiciones]);

  useEffect(() => {
    if (!session) {
      setContext(null);
      return;
    }
    if (mfa === null && !context && !contextError) loadContext();
  }, [session, mfa, context, contextError, loadContext]);

  const isOwner = String(session?.user?.email || '').trim().toLowerCase() === 'admin@sistema.com';

  let body;
  if (session === undefined || (session && mfa === undefined)) {
    body = <Splash text="Iniciando…" />;
  } else if (!session) {
    body = <LoginScreen online={online} />;
  } else if (mfa) {
    body = (
      <MfaScreen factorId={mfa} online={online} onVerified={() => setMfa(null)} onCancel={logout} />
    );
  } else if (contextError) {
    body = (
      <main className="ra-center">
        <section className="ra-card ra-status">
          <h2>No se pudo conectar con CCO</h2>
          <p>{contextError}</p>
          <button className="ra-btn" onClick={loadContext} disabled={!online}>
            Reintentar
          </button>
          <button className="ra-btn ra-btn-ghost" onClick={logout}>
            Cerrar sesión
          </button>
        </section>
      </main>
    );
  } else if (!context) {
    body = <Splash text="Validando acceso…" />;
  } else if (screen.name === 'admin_privado' && isOwner) {
    body = (
      <AdminPrivado
        online={online}
        onBack={() => setScreen({ name: 'lista' })}
        onOpenDetalle={(id) => setScreen({ name: 'detalle', id, returnTo: 'admin_privado' })}
      />
    );
  } else if (screen.name === 'nueva') {
    body = (
      <NuevaRendicion
        context={context}
        online={online}
        appendTarget={screen.appendTarget || null}
        openRendiciones={openRendiciones}
        onBack={() =>
          screen.appendTarget
            ? setScreen({ name: 'detalle', id: screen.appendTarget.id })
            : setScreen({ name: 'lista' })
        }
        onOpenExisting={(id) => setScreen({ name: 'detalle', id })}
        onAppended={() => {
          refreshOpenRendiciones();
          setScreen({ name: 'detalle', id: screen.appendTarget.id });
        }}
        onCreated={({ report, failed }) => {
          refreshOpenRendiciones();
          setScreen({ name: 'enviada', report, failed });
        }}
      />
    );
  } else if (screen.name === 'enviada') {
    body = (
      <RendicionEnviada
        report={screen.report}
        failed={screen.failed}
        onNew={() => setScreen({ name: 'nueva' })}
        onView={() => setScreen({ name: 'detalle', id: screen.report.id })}
        onList={() => setScreen({ name: 'lista' })}
      />
    );
  } else if (screen.name === 'detalle') {
    body = (
      <DetalleRendicion
        id={screen.id}
        online={online}
        onBack={() => {
          refreshOpenRendiciones();
          setScreen({ name: screen.returnTo || 'lista' });
        }}
        onAddMore={(rendicion) => setScreen({ name: 'nueva', appendTarget: rendicion })}
      />
    );
  } else {
    body = (
      <MisRendiciones
        context={context}
        online={online}
        onNew={() => {
          refreshOpenRendiciones();
          setScreen({ name: 'nueva' });
        }}
        onOpen={(id) => setScreen({ name: 'detalle', id })}
        onLogout={logout}
        onCheckUpdate={() => checkRendicionesOTA(setOtaStatus, { manual: true })}
        onSecretTrigger={isOwner ? () => setScreen({ name: 'admin_privado' }) : undefined}
      />
    );
  }

  return (
    <div className="ra-root">
      {!online && (
        <div className="ra-offline" role="status">
          Sin internet · Los envíos se habilitan al recuperar la conexión
        </div>
      )}
      {body}
      <RendicionesUpdateOverlay updateInfo={otaStatus} onApplyNow={applyRendicionesUpdate} />
      <Toaster position="top-center" richColors closeButton />
    </div>
  );
}

function Splash({ text }) {
  return (
    <main className="ra-center">
      <span className="ra-spinner" />
      <p className="ra-muted">{text}</p>
    </main>
  );
}
