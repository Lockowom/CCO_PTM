import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';

console.log('🚀 Iniciando despliegue OTA para APK Rendiciones CCO...');

// Cargar .env de la raíz si las variables no están ya en process.env
const envPath = path.resolve('.env');
if (fs.existsSync(envPath)) {
  for (const raw of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    const val = line
      .slice(eq + 1)
      .trim()
      .replace(/^["']|["']$/g, '');
    if (key && !process.env[key]) process.env[key] = val;
  }
}

// 0. Guarda de seguridad: no compilar sin variables de Supabase
if (
  !process.env.VITE_SUPABASE_URL ||
  !(process.env.VITE_SUPABASE_KEY || process.env.VITE_SUPABASE_ANON_KEY)
) {
  console.error('\n❌ ABORTADO: faltan VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY en .env.');
  console.error('   Sin ellas la APK abriría sin conexión a CCO.');
  console.error('   Crea o copia tu archivo .env en la raíz del proyecto antes de compilar.\n');
  process.exit(1);
}

// 1. Incrementar versión correlativa en mobile/rendiciones/package.json
const mobilePkgPath = path.resolve('mobile/rendiciones/package.json');
const mobilePkg = JSON.parse(fs.readFileSync(mobilePkgPath, 'utf8'));
const parts = String(mobilePkg.version || '1.0.0').split('.');
parts[2] = String(Number.parseInt(parts[2] || '0', 10) + 1);
const nextVersion = parts.join('.');
mobilePkg.version = nextVersion;
fs.writeFileSync(mobilePkgPath, `${JSON.stringify(mobilePkg, null, 2)}\n`);
console.log(`✅ Versión correlativa de Rendiciones actualizada a ${nextVersion}`);

// 1.1 Sincronizar versionCode y versionName en android-rendiciones/app/build.gradle
const gradlePath = path.resolve('android-rendiciones/app/build.gradle');
if (fs.existsSync(gradlePath)) {
  let gradle = fs.readFileSync(gradlePath, 'utf8');
  gradle = gradle.replace(/versionCode\s+(\d+)/, (_m, code) => `versionCode ${Number(code) + 1}`);
  gradle = gradle.replace(/versionName\s+"[^"]+"/, `versionName "${nextVersion}"`);
  fs.writeFileSync(gradlePath, gradle);
  console.log(`✅ build.gradle sincronizado a v${nextVersion}`);
}

// 2. Build web independiente
console.log('🏗️ Compilando bundle de Rendiciones (Vite)...');
execSync('npm run build:rendiciones', { stdio: 'inherit' });

// 3. Sincronizar con Capacitor (compatible con Windows y Linux)
console.log('🔄 Sincronizando assets y CapacitorUpdater con android-rendiciones...');
const capBin = path.resolve(
  'node_modules',
  '.bin',
  process.platform === 'win32' ? 'cap.cmd' : 'cap'
);
execSync(`"${capBin}" sync android`, {
  cwd: path.resolve('mobile/rendiciones'),
  stdio: 'inherit'
});

console.log(`\n✅ Rendiciones CCO v${nextVersion} preparada.`);
console.log('👉 Sube el cambio a main para publicar la actualización OTA automática.');
