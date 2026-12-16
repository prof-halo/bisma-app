import { Link, NavLink, Outlet } from "react-router-dom";
import { Logo } from "../components/Logo";
import { useStore, waLink } from "./data";
import { useCustomer } from "../lib/customer";

export default function StoreLayout() {
  const { cat, count } = useStore();
  const { account } = useCustomer();
  const b = cat?.business;
  const wa = waLink(b?.whatsapp, "Hello BISMA, I have a question.");
  return (
    <div className="flex min-h-dvh flex-col bg-cream-50">
      <header className="sticky top-0 z-30 border-b border-cream-300/70 bg-cream-50/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3">
          <Link to="/" aria-label="BISMA home"><Logo size="sm" /></Link>
          <nav className="flex items-center gap-1 text-sm font-medium">
            <NavLink to="/shop" className={({ isActive }) => `rounded-full px-3 py-2 ${isActive ? "bg-blush-100 text-blush-800" : "text-ink-soft hover:text-ink"}`}>Shop</NavLink>
            <NavLink to={account ? "/account" : "/account/sign-in"} className={({ isActive }) => `whitespace-nowrap rounded-full px-3 py-2 ${isActive ? "bg-blush-100 text-blush-800" : "text-ink-soft hover:text-ink"}`}>{account ? "Account" : "Sign in"}</NavLink>
            <NavLink to="/login" className="hidden rounded-full px-3 py-2 text-ink-soft hover:text-ink sm:inline">Staff login</NavLink>
            <NavLink to="/cart" className="relative rounded-full bg-blush-600 px-4 py-2 text-white">Cart{count ? <span className="ml-1.5 rounded-full bg-white px-1.5 text-xs font-bold text-blush-700">{count}</span> : null}</NavLink>
          </nav>
        </div>
      </header>
      <main className="flex-1"><Outlet /></main>
      <footer className="mt-16 border-t border-cream-300 bg-cream-100">
        <div className="mx-auto grid max-w-6xl gap-6 px-4 py-10 text-sm text-ink-soft sm:grid-cols-3">
          <div><Logo size="sm" /><p className="mt-3">{b?.tagline}</p></div>
          <div><div className="font-semibold text-ink">Visit or call</div>{b?.address ? <p className="mt-1">{b.address}</p> : null}{b?.phone ? <p><a href={`tel:${b.phone}`} className="underline">{b.phone}</a></p> : null}{b?.email ? <p>{b.email}</p> : null}</div>
          <div><div className="font-semibold text-ink">Chat with us</div>{wa ? <a href={wa} target="_blank" rel="noreferrer" className="mt-2 inline-flex items-center gap-2 rounded-full bg-[#25D366] px-4 py-2 font-semibold text-white">WhatsApp us</a> : <p className="mt-1">—</p>}
            <p className="mt-3 text-xs">Your details are used only to process your order, in line with Ghana's Data Protection Act, 2012.</p></div>
        </div>
        <div className="pb-6 text-center text-xs text-ink-faint">© {new Date().getFullYear()} {b?.business_name ?? "Bisma Baby and Mother Care Shop"} · <Link to="/login" className="underline">Staff sign in</Link></div>
      </footer>
      {wa ? <a href={wa} target="_blank" rel="noreferrer" aria-label="WhatsApp" className="fixed bottom-5 right-5 z-30 flex h-14 w-14 items-center justify-center rounded-full bg-[#25D366] text-white shadow-lg">
        <svg viewBox="0 0 24 24" className="h-7 w-7" fill="currentColor"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm5.3 14.1c-.2.6-1.3 1.2-1.8 1.2-.5.1-1 .1-1.7-.1-.4-.1-.9-.3-1.5-.6-2.7-1.2-4.4-3.9-4.6-4.1-.1-.2-1.1-1.4-1.1-2.7s.7-1.9.9-2.2c.2-.3.5-.3.7-.3h.5c.2 0 .4 0 .6.5l.8 2c.1.2.1.3 0 .5l-.3.5-.4.4c-.1.1-.3.3-.1.6.2.3.7 1.2 1.6 1.9 1.1 1 2 1.3 2.3 1.4.3.1.5.1.6-.1l.9-1c.2-.3.4-.2.7-.1l1.9.9c.3.1.5.2.5.3.1.2.1.7-.1 1.3z" /></svg></a> : null}
    </div>
  );
}
