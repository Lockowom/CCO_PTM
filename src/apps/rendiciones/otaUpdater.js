import { Capacitor } from '@capacitor/core';
import { CapacitorUpdater } from '@capgo/capacitor-updater';

const APP_ID = 'com.cco.rendiciones';
const OTA_URL = 'https://vtrtyzbgpsvqwbfoudaf.supabase.co/functions/v1/ota-updates';

let inFlight = false;

export const APP_VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '1.0.2';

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

export async function checkRendicionesOTA(onStatus) {
  if (!Capacitor.isNativePlatform() || inFlight) return;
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
        device_id: device?.deviceId,
        version_name: currentVersion,
        version_build: nativeVersion,
        platform: Capacitor.getPlatform()
      })
    });
    if (!res.ok) return;
    const data = await res.json();
    if (!data?.url || !data?.version) return;

    const effective =
      compareVersions(nativeVersion, currentVersion) > 0 ? nativeVersion : currentVersion;
    if (compareVersions(data.version, effective) <= 0) return;

    onStatus?.({ phase: 'downloading', version: data.version });
    const bundle = await CapacitorUpdater.download({
      url: data.url,
      version: data.version,
      ...(data.checksum ? { checksum: data.checksum } : {})
    });
    if (!bundle?.id) return;

    onStatus?.({ phase: 'applying', version: data.version });
    await CapacitorUpdater.set({ id: bundle.id });
    await CapacitorUpdater.reload();
  } catch (err) {
    console.warn('Rendiciones OTA check error:', err);
    onStatus?.(null);
  } finally {
    inFlight = false;
  }
}

export async function initRendicionesOTA(onStatus) {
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
    setTimeout(() => {
      checkRendicionesOTA(onStatus);
    }, 2500);
  } catch (err) {
    console.warn('Rendiciones OTA init error:', err);
  }
}
