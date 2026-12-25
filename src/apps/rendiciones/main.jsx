import React from 'react';
import ReactDOM from 'react-dom/client';
import './rendicionesApp.css';

const rootEl = document.getElementById('root');
const root = ReactDOM.createRoot(rootEl);

function FatalCard({ title, detail }) {
  return (
    <main className="ra-login-page">
      <section className="ra-login-card">
        <div className="ra-login-hero">
          <div className="ra-brand-badge ra-brand-badge-lg" aria-hidden="true">
            !
          </div>
        </div>
        <div className="ra-login-body">
          <h1>{title}</h1>
          <p className="ra-login-sub">{detail}</p>
          <button
            type="button"
            className="ra-btn ra-btn-full"
            onClick={() => window.location.reload()}
          >
            Reintentar
          </button>
          <p className="ra-login-foot">
            CCO Rendiciones v{typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '1.0.1'}
          </p>
        </div>
      </section>
    </main>
  );
}

class AppErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }
  static getDerivedStateFromError(error) {
    return { error };
  }
  render() {
    if (this.state.error) {
      return (
        <FatalCard
          title="Error al abrir la app"
          detail={String(this.state.error?.message || this.state.error)}
        />
      );
    }
    return this.props.children;
  }
}

async function boot() {
  const url = import.meta.env.VITE_SUPABASE_URL;
  const key = import.meta.env.VITE_SUPABASE_KEY || import.meta.env.VITE_SUPABASE_ANON_KEY;
  if (!url || !key) {
    root.render(
      <FatalCard
        title="Falta configuración de CCO"
        detail="Esta APK se compiló sin las variables de Supabase (.env). Recompila con el archivo .env en la raíz del proyecto."
      />
    );
    return;
  }
  try {
    const { default: RendicionesApp } = await import('./RendicionesApp');
    root.render(
      <React.StrictMode>
        <AppErrorBoundary>
          <RendicionesApp />
        </AppErrorBoundary>
      </React.StrictMode>
    );
  } catch (err) {
    root.render(
      <FatalCard
        title="No se pudo iniciar la app"
        detail={String(err?.message || err || 'Error desconocido al cargar el módulo.')}
      />
    );
  }
}

boot();
