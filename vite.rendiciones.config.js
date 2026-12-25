import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';

const rootDir = fileURLToPath(new URL('.', import.meta.url));
const mobilePkg = JSON.parse(
  readFileSync(path.resolve(rootDir, 'mobile/rendiciones/package.json'), 'utf8')
);
const logoPath = path.resolve(rootDir, 'public/logo-ptm.png');

function copyLogoPlugin() {
  return {
    name: 'rendiciones-logo',
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'logo-ptm.png',
        source: readFileSync(logoPath)
      });
    },
    configureServer(server) {
      server.middlewares.use('/logo-ptm.png', (_req, res) => {
        res.setHeader('Content-Type', 'image/png');
        res.end(readFileSync(logoPath));
      });
    }
  };
}

export default defineConfig(({ mode, command }) => {
  const env = loadEnv(mode, rootDir, '');
  const hasSupabase =
    Boolean(env.VITE_SUPABASE_URL || process.env.VITE_SUPABASE_URL) &&
    Boolean(
      env.VITE_SUPABASE_KEY ||
        env.VITE_SUPABASE_ANON_KEY ||
        process.env.VITE_SUPABASE_KEY ||
        process.env.VITE_SUPABASE_ANON_KEY
    );

  if (command === 'build' && !hasSupabase) {
    console.warn(
      '\n⚠️  ADVERTENCIA: faltan VITE_SUPABASE_URL y VITE_SUPABASE_ANON_KEY (o VITE_SUPABASE_KEY) en .env.'
    );
    console.warn(
      '   Sin estas variables, la APK no podrá conectarse a CCO. Agrega tu .env en la raíz antes de compilar.\n'
    );
  }

  return {
    root: path.resolve(rootDir, 'src/apps/rendiciones'),
    envDir: rootDir,
    publicDir: false,
    base: './',
    define: {
      __APP_VERSION__: JSON.stringify(mobilePkg.version || '1.0.1')
    },
    resolve: {
      alias: {
        '@': path.resolve(rootDir, './src')
      }
    },
    plugins: [react(), copyLogoPlugin()],
    build: {
      outDir: path.resolve(rootDir, 'dist-rendiciones'),
      emptyOutDir: true,
      assetsDir: 'assets'
    },
    server: {
      port: 5174,
      strictPort: true
    }
  };
});
