export function LogoMark({ className = "h-10 w-10" }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden="true">
      <circle cx="32" cy="32" r="31" fill="#FBEDEF" />
      <circle cx="25" cy="17" r="7" fill="#B76E79" />
      <path d="M13 53c0-15 6-26 14-26 6 0 10 3 13 7" fill="none" stroke="#B76E79" strokeWidth="5" strokeLinecap="round" />
      <circle cx="40" cy="35.5" r="5.5" fill="#C98A93" />
      <path d="M24 44c5 7 18 8 26 0" fill="none" stroke="#8B6B5C" strokeWidth="4.5" strokeLinecap="round" />
    </svg>
  );
}

export function Logo({ size = "md", sub = true }: { size?: "sm" | "md" | "lg"; sub?: boolean }) {
  const mark = size === "lg" ? "h-16 w-16" : size === "sm" ? "h-8 w-8" : "h-11 w-11";
  const word = size === "lg" ? "text-4xl" : size === "sm" ? "text-xl" : "text-2xl";
  return (
    <div className="flex items-center gap-3">
      <LogoMark className={mark} />
      <div className="leading-none">
        <div className={`font-serif font-bold tracking-[0.18em] text-cocoa-700 ${word}`}>BISMA</div>
        {sub ? <div className="mt-1 text-[10px] font-medium uppercase tracking-[0.22em] text-blush-600">Baby &amp; Mother Care</div> : null}
      </div>
    </div>
  );
}
