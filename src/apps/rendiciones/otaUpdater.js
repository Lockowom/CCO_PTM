import { Capacitor } from '@capacitor/core';
import { CapacitorUpdater } from '@capgo/capacitor-updater';
import { toast } from 'sonner';

const APP_ID = 'com.cco.rendiciones';
const OTA_URL = 'https://vtrtyzbgpsvqwbfoudaf.supabase.co/functions/v1/ota-updates';

let inFlight = false;
let listenersBound = false;
let statusHandler = null;
let lastCheckAt = 0;

export const APP_VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '1.0.3';

const versionParts = (value) =>
  String(value || '')
    .trim()
    .replace(/^v/i, '')
    .split(/[.+_-]/)
    .map((part) => Number.parseInt(part, 10))
    .map((part) => (Number.isFinite(part) ? part : 0));

export function compareVersions(left, right) {
  const a = versionParts(left);
  const b = versionParts(right);
  const length = Math.max(a.length, b.length);
  for (let i = 0; i < length; i += 1) {
    const delta = (a[i] || 0) - (b[i] || 0);
    if (delta !== 0) return delta > 0 ? 1 : -1;
  }
  return 0;
}

export async function getInstalledVersion() {
  if (!Capacitor.isNativePlatform()) return APP_VERSION;
  try {
    const current = await CapacitorUpdater.current();
    const bundleVer =
      current?.bundle?.version && current.bundle.version !== 'builtin'
        ? current.bundle.version
        : null;
    const nativeVer = current?.native || APP_VERSION;
    if (bundleVer && compareVersions(bundleVer, nativeVer) > 0) return bundleVer;
    return bundleVer || nativeVer || APP_VERSION;
  } catch {
    return APP_VERSION;
  }
}

export async function applyRendicionesUpdate(bundleId) {
  if (!bundleId) return;
  statusHandler?.((prev) => ({ ...(prev || {}), phase: 'applying', bundleId }));
  try {
    await CapacitorUpdater.set({ id: bundleId });
  } catch (err) {
    console.warn('Rendiciones OTA set() failed:', err);
  }
  try {
    await CapacitorUpdater.reload();
  } catch (err) {
    console.warn('Rendiciones OTA reload() failed:', err);
    window.location.reload();
  }
}

export async function checkRendicionesOTA(onStatus, { manual = false } = {}) {
  if (onStatus) statusHandler = onStatus;
  if (!Capacitor.isNativePlatform()) {
    if (manual) toast.info(`Versión web v${APP_VERSION}`);
    return { status: 'web' };
  }
  if (inFlight) return { status: 'downloading' };
  if (!manual && Date.now() - lastCheckAt < 15000) return { status: 'throttled' };
  lastCheckAt = Date.now();
  inFlight = true;

  try {
    const [current, device] = await Promise.all([
      CapacitorUpdater.current(),
      CapacitorUpdater.getDeviceId()
    ]);
    const currentVersion =
      current?.bundle?.version && current.bundle.version !== 'builtin'
        ? current.bundle.version
        : APP_VERSION;
    const nativeVersion = current?.native || APP_VERSION;

    const res = await fetch(OTA_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        app_id: APP_ID,
        device_id: String(device?.deviceId || '').toLowerCase(),
        version_name: currentVersion,
        version_build: nativeVersion,
        platform: Capacitor.getPlatform(),
        plugin_version: '8.51.3'
      })
    });
    if (!res.ok) {
      if (manual) toast.error('No se pudo consultar actualizaciones ahora.');
      return { status: 'error' };
    }
    const data = await res.json();
    const effective =
      compareVersions(nativeVersion, currentVersion) > 0 ? nativeVersion : currentVersion;

    if (!data?.url || !data?.version || compareVersions(data.version, effective) <= 0) {
      if (manual) toast.success(`Ya tienes la última versión (v${effective}).`);
      return { status: 'up-to-date', version: effective };
    }

    statusHandler?.({ phase: 'downloading', version: data.version, percent: 5 });
    const bundle = await CapacitorUpdater.download({
      url: data.url,
      version: data.version,
      ...(data.checksum ? { checksum: data.checksum } : {})
    });
    if (!bundle?.id) {
      statusHandler?.(null);
      if (manual) toast.error('No se pudo descargar la actualización.');
      return { status: 'error' };
    }

    statusHandler?.({ phase: 'ready', version: data.version, bundleId: bundle.id });
    return { status: 'ready', version: data.version, bundleId: bundle.id };
  } catch (err) {
    console.warn('Rendiciones OTA check error:', err);
    statusHandler?.(null);
    if (manual) toast.error('Error al buscar actualización. Revisa tu conexión.');
    return { status: 'error' };
  } finally {
    inFlight = false;
  }
}

export async function initRendicionesOTA(onStatus) {
  statusHandler = onStatus;
  if (!Capacitor.isNativePlatform()) return;
  try {
    const installed = await CapacitorUpdater.current();
    const activeBundle = installed?.bundle?.version;
    const nativeVersion = installed?.native;
    if (
      activeBundle &&
      activeBundle !== 'builtin' &&
      nativeVersion &&
      compareVersions(activeBundle, nativeVersion) < 0
    ) {
      await CapacitorUpdater.reset({ toLastSuccessful: false });
      return;
    }
    await CapacitorUpdater.notifyAppReady();

    if (!listenersBound) {
      listenersBound = true;

      CapacitorUpdater.addListener('download', (event) => {
        statusHandler?.({
          phase: 'downloading',
          version: event?.bundle?.version || event?.version || 'nueva',
          percent: Math.max(0, Math.min(100, Math.round(event?.percent ?? 0)))
        });
      });

      CapacitorUpdater.addListener('downloadComplete', (event) => {
        const bundleId = event?.bundle?.id;
        if (!bundleId) return;
        statusHandler?.({
          phase: 'ready',
          version: event?.bundle?.version || 'nueva',
          bundleId
        });
      });

      CapacitorUpdater.addListener('downloadFailed', () => {
        statusHandler?.(null);
        toast.error('No se pudo descargar la actualización. Se reintentará automáticamente.');
      });

      CapacitorUpdater.addListener('updateFailed', () => {
        statusHandler?.(null);
        toast.error('Error al aplicar actualización. Se restauró la versión anterior.');
      });

      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') {
          checkRendicionesOTA(statusHandler);
        }
      });

      window.addEventListener('online', () => {
        checkRendicionesOTA(statusHandler);
      });
    }

    setTimeout(() => {
      checkRendicionesOTA(statusHandler);
    }, 1500);
  } catch (err) {
    console.warn('Rendiciones OTA init error:', err);
  }
}
