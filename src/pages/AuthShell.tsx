import type { ReactNode } from "react";
import { Logo } from "../components/Logo";

export default function AuthShell({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center bg-gradient-to-b from-blush-100 via-cream-100 to-cream-200 px-4 py-10">
      <div className="mb-8"><Logo size="lg" /></div>
      <div className="w-full max-w-sm rounded-3xl border border-white/80 bg-white/90 p-6 shadow-card backdrop-blur">{children}</div>
      <p className="mt-8 text-xs text-ink-faint">BISMA Management System · Bisma Baby and Mother Care Shop</p>
    </div>
  );
}
