import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';

const rootDir = fileURLToPath(new URL('.', import.meta.url));
const pkg = JSON.parse(readFileSync(path.resolve(rootDir, 'package.json'), 'utf8'));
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

export default defineConfig({
  root: path.resolve(rootDir, 'src/apps/rendiciones'),
  envDir: rootDir,
  publicDir: false,
  base: './',
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version)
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
});
