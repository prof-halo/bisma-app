import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: "autoUpdate",
      includeAssets: ["icon.svg", "logo-mark.svg", "apple-touch-icon.png"],
      manifest: {
        name: "BISMA Management System",
        short_name: "BISMA",
        description: "Bisma Baby and Mother Care Shop — shop management",
        theme_color: "#B76E79",
        background_color: "#FBF6EF",
        display: "standalone",
        start_url: "/manage",
        scope: "/",
        icons: [
          { src: "icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "icon-512.png", sizes: "512x512", type: "image/png" },
          { src: "icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
      },
      workbox: { navigateFallback: "/index.html", globPatterns: ["**/*.{js,css,html,svg,png,woff2}"], globIgnores: ["**/jspdf*", "**/html2canvas*", "**/index.es-*", "**/purify*"], navigateFallbackDenylist: [/^\/(rest|auth|storage)\//] },
    }),
  ],
});
