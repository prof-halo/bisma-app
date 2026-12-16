import type { CapacitorConfig } from "@capacitor/cli";

// Android app for BISMA. It shows the live website, so screen changes reach phones without reinstalling.
// Only changes under android/ (or this file) need a new APK; the "Android APK" GitHub workflow builds it.
const config: CapacitorConfig = {
  appId: "app.bisma.manage",
  appName: "BISMA",
  webDir: "dist",
  android: { allowMixedContent: false },
  server: { url: "https://bisma-app-3et.pages.dev/manage", cleartext: false },
};
export default config;
