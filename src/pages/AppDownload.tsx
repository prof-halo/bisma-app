import { useEffect, useState, useSyncExternalStore } from "react";
import { Link } from "react-router-dom";
import { Logo } from "../components/Logo";
import { Icon } from "../components/Icon";
import { Alert } from "../components/ui";
import { canPromptInstall, isAndroidApp, isDesktopApp, isInstalledWebApp, onInstallChange, promptInstall } from "../lib/install";

const REPO = "prof-halo/bisma-app";
export const APK_URL = `https://github.com/${REPO}/releases/download/latest-apk/bisma.apk`;
export const WINDOWS_URL = `https://github.com/${REPO}/releases/download/latest-windows/BISMA-Setup.exe`;
const SITE = "bisma-app-3et.pages.dev";

interface Rel { build: number; date: string; size: number }
async function latest(tag: string, ext: string): Promise<Rel | null> {
  const r = await fetch(`https://api.github.com/repos/${REPO}/releases/tags/${tag}`, { cache: "no-store" });
  if (!r.ok) return null;
  const rel = (await r.json()) as { name?: string; published_at?: string; assets?: { name: string; size: number }[] };
  return {
    build: +((rel.name ?? "").match(/(?:build |1\.0\.)(\d+)/)?.[1] ?? 0),
    date: rel.published_at ?? "",
    size: rel.assets?.find((a) => a.name.endsWith(ext))?.size ?? 0,
  };
}
const when = (d: string) => (d ? new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "");
const mb = (n: number) => (n ? `${(n / 1048576).toFixed(n > 20 * 1048576 ? 0 : 1)} MB` : "");

/** "Get the app" page: Android app, Windows app, and install-from-browser for iPhone and other computers. */
export default function AppDownload() {
  const android = isAndroidApp();
  const desktop = isDesktopApp();
  const installed = isInstalledWebApp();
  const canInstall = useSyncExternalStore(onInstallChange, canPromptInstall);
  const ua = navigator.userAgent;
  const isIos = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  const isAndroidPhone = /Android/.test(ua);

  const [apk, setApk] = useState<Rel | null | undefined>(undefined);
  const [win, setWin] = useState<Rel | null | undefined>(undefined);
  const [mine, setMine] = useState<number | null>(null);
  useEffect(() => {
    void latest("latest-apk", ".apk").then(setApk).catch(() => setApk(null));
    void latest("latest-windows", ".exe").then(setWin).catch(() => setWin(null));
    if (android) void import("@capacitor/app").then(({ App }) => App.getInfo()).then((i) => setMine(+(i.build || 0))).catch(() => undefined);
  }, [android]);
  const upToDate = android && apk && mine !== null && mine >= apk.build;

  const card = "rounded-3xl border border-white/80 bg-white/90 p-5 shadow-card backdrop-blur";
  const chips = (r: Rel | null | undefined) => (r ? [r.build ? `Version 1.0.${r.build}` : "", when(r.date), mb(r.size)].filter(Boolean).join(" · ") : r === null ? "Not published yet" : "Checking…");

  return (
    <div className="min-h-dvh bg-gradient-to-b from-blush-100 via-cream-100 to-cream-200 px-4 py-8">
      <div className="mx-auto max-w-2xl space-y-4">
        <div className="flex items-center justify-between">
          <Logo />
          <Link to="/manage" className="btn-secondary">Back to BISMA</Link>
        </div>
        <div>
          <h1 className="font-serif text-3xl font-semibold">Get the BISMA app</h1>
          <p className="mt-1 text-ink-soft">Use BISMA like a normal app on your phone or computer, with its own icon. Screens update by themselves; your records stay safe on the server.</p>
        </div>

        {android || desktop || installed ? <Alert kind="ok">You are already using the BISMA app on this device.{android && !upToDate && apk ? " A newer version is below." : ""}</Alert> : null}

        {/* Android */}
        <section className={card}>
          <div className="flex items-start gap-4">
            <div className="rounded-2xl bg-blush-100 p-3 text-blush-700"><Icon name="phone" className="h-7 w-7" /></div>
            <div className="min-w-0 flex-1">
              <h2 className="text-lg font-semibold">Android phone or tablet</h2>
              <p className="text-sm text-ink-faint">{chips(apk)}{android && mine !== null ? ` · On this phone: 1.0.${mine}` : ""}</p>
            </div>
          </div>
          {upToDate ? <div className="mt-3"><Alert kind="ok">This phone has the latest version. Nothing to do.</Alert></div> : null}
          <a className={`${isAndroidPhone || android ? "btn-primary" : "btn-secondary"} mt-4 w-full py-3 text-base`} href={APK_URL}>
            <Icon name="download" /> {android ? (upToDate ? "Download again" : "Update the app now") : "Download for Android"}
          </a>
          <details className="mt-3 text-sm">
            <summary className="cursor-pointer font-medium text-blush-700">How to install or update</summary>
            <ol className="mt-2 list-decimal space-y-1 pl-5 text-ink-soft">
              <li>Tap the button above on the phone. The file <b>bisma.apk</b> downloads.</li>
              <li>Open the downloaded file (from the notification or the Downloads folder).</li>
              <li>If asked, allow your browser to <b>install unknown apps</b>, then go back and tap <b>Install</b> (or Update).</li>
              <li>If Play Protect warns, tap <b>More details › Install anyway</b>. It warns because the app is not from the Play Store.</li>
              <li>If it says <b>App not installed</b>, uninstall the old BISMA app first and try again. Nothing is lost; just sign in again.</li>
            </ol>
          </details>
        </section>

        {/* Windows */}
        <section className={card}>
          <div className="flex items-start gap-4">
            <div className="rounded-2xl bg-blush-100 p-3 text-blush-700"><Icon name="box" className="h-7 w-7" /></div>
            <div className="min-w-0 flex-1">
              <h2 className="text-lg font-semibold">Windows computer</h2>
              <p className="text-sm text-ink-faint">{chips(win)}</p>
            </div>
          </div>
          <a className={`${!isAndroidPhone && !isIos && !android ? "btn-primary" : "btn-secondary"} mt-4 w-full py-3 text-base`} href={WINDOWS_URL}>
            <Icon name="download" /> Download for Windows
          </a>
          <p className="mt-3 text-sm text-ink-soft">
            Double-click <b>BISMA-Setup.exe</b>. It installs in a few seconds and adds a desktop and Start menu icon. If Windows says
            "Windows protected your PC", click <b>More info</b> then <b>Run anyway</b> (the app is not signed with a paid certificate).
          </p>
        </section>

        {/* Install from the browser */}
        <section className={card}>
          <h2 className="text-lg font-semibold">iPhone, Mac and other computers</h2>
          {canInstall ? (
            <>
              <p className="mt-1 text-sm text-ink-soft">This browser can install BISMA straight away.</p>
              <button className="btn-primary mt-3 w-full py-3 text-base" onClick={() => void promptInstall()}><Icon name="plus" /> Install BISMA on this device</button>
            </>
          ) : null}
          <ul className="mt-2 space-y-2 text-sm text-ink-soft">
            <li><b>iPhone / iPad:</b> open {SITE} in <b>Safari</b>, tap the <b>Share</b> button, then <b>Add to Home Screen</b>.</li>
            <li><b>Computer (Chrome or Edge):</b> open {SITE} and click the install icon at the right of the address bar.</li>
          </ul>
        </section>

        <p className="text-center text-xs text-ink-faint">You do not have to install anything: BISMA also works in any browser at {SITE}.</p>
      </div>
    </div>
  );
}
