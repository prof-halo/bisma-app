// Install support: detects the Android and Windows apps, and keeps the browser's
// "Install app" offer (Chrome/Edge) so the app page can show its own Install button.

const REPO = "prof-halo/bisma-app";
export const RELEASES_API = `https://api.github.com/repos/${REPO}/releases/tags/`;
/** Public download links, refreshed by the Android APK / Windows installer GitHub workflows. */
export const APK_URL = `https://github.com/${REPO}/releases/download/latest-apk/bisma.apk`;
export const WINDOWS_URL = `https://github.com/${REPO}/releases/download/latest-windows/BISMA-Setup.exe`;

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

/** True inside the BISMA Windows app. */
export const isDesktopApp = () => /BismaDesktop|Electron\//.test(navigator.userAgent);
/** True inside the BISMA Android app. */
export const isAndroidApp = () => !!(window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.();
/** True when opened from a home-screen / desktop shortcut made by "Install" or "Add to Home Screen". */
export const isInstalledWebApp = () =>
  window.matchMedia?.("(display-mode: standalone)").matches || (navigator as unknown as { standalone?: boolean }).standalone === true;

let deferred: InstallPromptEvent | null = null;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((f) => f());

/** Call once at start-up, before React renders, so the browser's offer is not missed. */
export function captureInstallPrompt() {
  window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); deferred = e as InstallPromptEvent; notify(); });
  window.addEventListener("appinstalled", () => { deferred = null; notify(); });
}
export const canPromptInstall = () => deferred !== null;
export function onInstallChange(f: () => void) { listeners.add(f); return () => { listeners.delete(f); }; }

/** Shows the browser's own install dialog. Returns true when the person installed. */
export async function promptInstall() {
  if (!deferred) return false;
  const e = deferred;
  await e.prompt();
  const { outcome } = await e.userChoice;
  deferred = null; notify();
  return outcome === "accepted";
}

/**
 * Load the newest data and screens. Inside the Windows/Android apps there is no service worker,
 * so a plain reload is fresh; in browsers, ask the service worker for any new version first.
 */
export async function refreshApp() {
  try {
    const regs = (await navigator.serviceWorker?.getRegistrations?.()) ?? [];
    await Promise.all(regs.map((r) => r.update().catch(() => undefined)));
  } catch { /* reload anyway */ }
  location.reload();
}
