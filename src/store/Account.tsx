import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { errMsg } from "../lib/supabase";
import { shop, useCustomer } from "../lib/customer";
import { dateTime, money } from "../lib/format";
import { Alert, Field, PasswordInput, Spinner } from "../components/ui";
import { useStore, waLink } from "./data";
import { statusText } from "./Checkout";

/** Only allow going back to a page on this site after signing in. */
const safeNext = (n: string | null) => (n && n.startsWith("/") && !n.startsWith("//") ? n : "/account");

function Card({ title, children }: { title: string; children: ReactNode }) {
  return <div className="mx-auto max-w-md px-4 py-10"><h1 className="font-serif text-3xl text-ink">{title}</h1><div className="card mt-5 space-y-3 p-5">{children}</div></div>;
}

export function SignIn() {
  const { account, loading, signIn } = useCustomer();
  const [sp] = useSearchParams(); const next = safeNext(sp.get("next"));
  const nav = useNavigate();
  const { cat } = useStore();
  const [phone, setPhone] = useState(""); const [pw, setPw] = useState("");
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  if (loading) return <div className="py-24"><Spinner /></div>;
  if (account) return <Navigate to={next} replace />;
  async function submit(e: FormEvent) {
    e.preventDefault(); setErr(null); setBusy(true);
    try { await signIn(phone, pw); nav(next, { replace: true }); } catch (x) { setErr(errMsg(x)); } finally { setBusy(false); }
  }
  const wa = waLink(cat?.business.whatsapp, "Hello, I forgot the password for my online shop account. My phone number is ");
  return (
    <Card title="Sign in">
      <form onSubmit={submit} className="space-y-3">
        <Field label="Phone number"><input className="input" required type="tel" autoComplete="username" placeholder="024 000 0000" value={phone} onChange={(e) => setPhone(e.target.value)} /></Field>
        <Field label="Password"><PasswordInput required autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} /></Field>
        {err ? <Alert kind="error">{err}</Alert> : null}
        <button className="btn-primary w-full py-3 text-base" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button>
      </form>
      <p className="text-center text-sm text-ink-soft">New here? <Link to={`/account/sign-up?next=${encodeURIComponent(next)}`} className="font-semibold text-blush-700 underline">Create an account</Link></p>
      <p className="text-center text-xs text-ink-faint">Forgot your password? {wa ? <a href={wa} target="_blank" rel="noreferrer" className="underline">WhatsApp the shop</a> : "Call the shop"} and we'll set a new one for you.</p>
    </Card>
  );
}

export function SignUp() {
  const { account, loading, signUp } = useCustomer();
  const [sp] = useSearchParams(); const next = safeNext(sp.get("next"));
  const nav = useNavigate();
  const [f, setF] = useState({ full_name: "", phone: "", email: "", address: "", landmark: "", password: "", confirm: "" });
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  if (loading) return <div className="py-24"><Spinner /></div>;
  if (account) return <Navigate to={next} replace />;
  const set = (k: keyof typeof f, v: string) => setF({ ...f, [k]: v });
  async function submit(e: FormEvent) {
    e.preventDefault(); setErr(null);
    if (f.password !== f.confirm) { setErr("The two passwords are not the same."); return; }
    if (!agree) { setErr("Please agree to the use of your details."); return; }
    setBusy(true);
    try {
      await signUp({ full_name: f.full_name, phone: f.phone, password: f.password, email: f.email || undefined, address: f.address || undefined, landmark: f.landmark || undefined });
      nav(next, { replace: true });
    } catch (x) { setErr(errMsg(x)); } finally { setBusy(false); }
  }
  return (
    <Card title="Create your account">
      <p className="text-sm text-ink-soft">See all your orders in one place, check out faster and ask us for items we don't have yet.</p>
      <form onSubmit={submit} className="space-y-3">
        <Field label="Full name"><input className="input" required minLength={2} maxLength={80} autoComplete="name" value={f.full_name} onChange={(e) => set("full_name", e.target.value)} /></Field>
        <Field label="Phone number" hint="You'll sign in with this number."><input className="input" required type="tel" autoComplete="tel" placeholder="024 000 0000" value={f.phone} onChange={(e) => set("phone", e.target.value)} /></Field>
        <Field label="Email (optional)"><input className="input" type="email" autoComplete="email" value={f.email} onChange={(e) => set("email", e.target.value)} /></Field>
        <Field label="Delivery address / area (optional)"><textarea className="input" rows={2} maxLength={300} value={f.address} onChange={(e) => set("address", e.target.value)} /></Field>
        <Field label="Nearest landmark (optional)"><input className="input" maxLength={120} value={f.landmark} onChange={(e) => set("landmark", e.target.value)} /></Field>
        <Field label="Password" hint="At least 8 characters, with letters and numbers."><PasswordInput required minLength={8} autoComplete="new-password" value={f.password} onChange={(e) => set("password", e.target.value)} /></Field>
        <Field label="Type the password again"><PasswordInput required minLength={8} autoComplete="new-password" value={f.confirm} onChange={(e) => set("confirm", e.target.value)} /></Field>
        <label className="flex gap-2 text-xs text-ink-soft"><input type="checkbox" className="mt-0.5 h-4 w-4 accent-blush-600" checked={agree} onChange={(e) => setAgree(e.target.checked)} /> I agree that the shop may keep my name, phone and address to process my orders and requests.</label>
        {err ? <Alert kind="error">{err}</Alert> : null}
        <button className="btn-primary w-full py-3 text-base" disabled={busy}>{busy ? "Creating your account…" : "Create account"}</button>
      </form>
      <p className="text-center text-sm text-ink-soft">Already have an account? <Link to={`/account/sign-in?next=${encodeURIComponent(next)}`} className="font-semibold text-blush-700 underline">Sign in</Link></p>
    </Card>
  );
}

interface MyOrder { order_no: string; token: string; status: string; created_at: string; total: number; paid: number; fulfilment: string; items: { name: string; variant: string; qty: number }[] | null }
export interface MyRequest { id: string; request_no: string; item: string; details: string | null; qty: number; status: string; response: string | null; product_id: string | null; created_at: string; updated_at: string }
const REQ_STATUS: Record<string, [string, string]> = {
  new: ["Received", "bg-blush-100 text-blush-800"], looking: ["We're looking for it", "bg-amber-100 text-amber-800"], available: ["Available now", "bg-emerald-100 text-emerald-800"],
  fulfilled: ["Done", "bg-cream-200 text-ink-soft"], unavailable: ["Not available", "bg-cream-200 text-ink-soft"], cancelled: ["Cancelled", "bg-cream-200 text-ink-soft"],
};
export const ReqBadge = ({ s }: { s: string }) => <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${REQ_STATUS[s]?.[1] ?? "bg-cream-200"}`}>{REQ_STATUS[s]?.[0] ?? s}</span>;

export function AccountHome() {
  const { account, loading, signOut, refresh } = useCustomer();
  const nav = useNavigate();
  const [tab, setTab] = useState<"orders" | "requests" | "details">("orders");
  const [orders, setOrders] = useState<MyOrder[] | null>(null);
  const [reqs, setReqs] = useState<MyRequest[] | null>(null);
  const [msg, setMsg] = useState<{ k: "ok" | "error"; t: string } | null>(null);
  const load = async () => {
    const [o, r] = await Promise.all([shop.rpc("my_orders"), shop.rpc("my_item_requests")]);
    setOrders((o.data as MyOrder[]) ?? []); setReqs((r.data as MyRequest[]) ?? []);
  };
  useEffect(() => { if (account) void load(); }, [account?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (loading) return <div className="py-24"><Spinner /></div>;
  if (!account) return <Navigate to="/account/sign-in" replace />;
  const tabs: [typeof tab, string][] = [["orders", "My orders"], ["requests", "My requests"], ["details", "My details"]];
  return (
    <div className="mx-auto max-w-3xl px-4 py-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h1 className="font-serif text-3xl text-ink">Hello, {account.full_name.split(" ")[0]}</h1><p className="text-sm text-ink-soft">{account.phone}</p></div>
        <div className="flex gap-2"><Link to="/request" className="btn-secondary">Request an item</Link><button className="btn-secondary" onClick={async () => { await signOut(); nav("/"); }}>Sign out</button></div>
      </div>
      <div className="mt-6 flex gap-1 rounded-full bg-cream-100 p-1 text-sm font-medium">
        {tabs.map(([k, l]) => <button key={k} onClick={() => { setTab(k); setMsg(null); }} className={`flex-1 rounded-full px-3 py-2 ${tab === k ? "bg-white text-ink shadow-sm" : "text-ink-soft"}`}>{l}</button>)}
      </div>
      {msg ? <div className="mt-4"><Alert kind={msg.k}>{msg.t}</Alert></div> : null}
      <div className="mt-5">
        {tab === "orders" ? <OrdersTab orders={orders} reload={load} setMsg={setMsg} /> : null}
        {tab === "requests" ? <RequestsTab reqs={reqs} reload={load} setMsg={setMsg} /> : null}
        {tab === "details" ? <DetailsTab onSaved={async () => { await refresh(); setMsg({ k: "ok", t: "Your details are saved." }); }} /> : null}
      </div>
    </div>
  );
}

function OrdersTab({ orders, reload, setMsg }: { orders: MyOrder[] | null; reload: () => Promise<void>; setMsg: (m: { k: "ok" | "error"; t: string } | null) => void }) {
  const [no, setNo] = useState(""); const [tok, setTok] = useState(""); const [busy, setBusy] = useState(false); const [show, setShow] = useState(false);
  if (!orders) return <Spinner />;
  async function claim(e: FormEvent) {
    e.preventDefault(); setBusy(true); setMsg(null);
    const { error } = await shop.rpc("claim_order", { p_order_no: no, p_token: tok });
    setBusy(false);
    if (error) setMsg({ k: "error", t: errMsg(error) }); else { setMsg({ k: "ok", t: `Order ${no.toUpperCase()} added to your account.` }); setNo(""); setTok(""); setShow(false); void reload(); }
  }
  return (
    <div className="space-y-3">
      {!orders.length ? <div className="rounded-2xl border border-dashed border-cream-300 bg-white px-6 py-10 text-center text-ink-soft">No orders yet. <Link to="/shop" className="font-medium text-blush-700 underline">Start shopping</Link></div> : null}
      {orders.map((o) => {
        const due = Number(o.total) - Number(o.paid);
        return (
          <Link key={o.order_no} to={`/order/${o.order_no}?t=${o.token}`} className="card block p-4 hover:border-blush-300">
            <div className="flex flex-wrap items-baseline justify-between gap-2"><span className="font-semibold">{o.order_no}</span><span className="text-sm text-ink-soft">{dateTime(o.created_at)}</span></div>
            <div className="mt-1 text-sm text-ink-soft line-clamp-2">{(o.items ?? []).map((i) => `${Number(i.qty)} × ${i.name}${i.variant && i.variant !== "Standard" ? ` (${i.variant})` : ""}`).join(", ")}</div>
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
              <span className="rounded-full bg-blush-100 px-2.5 py-0.5 text-xs font-semibold text-blush-800">{statusText(o.status)}</span>
              <span className="text-sm"><span className="font-semibold">{money(o.total)}</span>{due > 0 && !["cancelled", "returned"].includes(o.status) ? <span className="ml-2 text-amber-700">{money(due)} to pay</span> : null}</span>
            </div>
          </Link>
        );
      })}
      {show ? <form onSubmit={claim} className="card space-y-3 p-4">
        <div className="font-semibold">Add an earlier order</div>
        <p className="text-sm text-ink-soft">For orders you placed before you had an account. The tracking code is in the order link (after <span className="font-mono">?t=</span>).</p>
        <div className="grid gap-2 sm:grid-cols-2">
          <input className="input" required placeholder="Order number, e.g. ORD-1001" value={no} onChange={(e) => setNo(e.target.value)} />
          <input className="input" required placeholder="Tracking code" value={tok} onChange={(e) => setTok(e.target.value)} />
        </div>
        <div className="flex gap-2"><button className="btn-primary" disabled={busy}>{busy ? "Adding…" : "Add order"}</button><button type="button" className="btn-secondary" onClick={() => setShow(false)}>Cancel</button></div>
      </form> : <button className="text-sm text-ink-soft underline" onClick={() => setShow(true)}>Ordered before you signed up? Add an earlier order</button>}
    </div>
  );
}

function RequestsTab({ reqs, reload, setMsg }: { reqs: MyRequest[] | null; reload: () => Promise<void>; setMsg: (m: { k: "ok" | "error"; t: string } | null) => void }) {
  if (!reqs) return <Spinner />;
  async function cancel(id: string) {
    const { error } = await shop.rpc("cancel_my_item_request", { p_id: id });
    if (error) setMsg({ k: "error", t: errMsg(error) }); else { setMsg({ k: "ok", t: "Request cancelled." }); void reload(); }
  }
  return (
    <div className="space-y-3">
      {!reqs.length ? <div className="rounded-2xl border border-dashed border-cream-300 bg-white px-6 py-10 text-center text-ink-soft">Looking for something we don't have? <Link to="/request" className="font-medium text-blush-700 underline">Ask us for it</Link> and we'll try to get it for you.</div> : null}
      {reqs.map((r) => (
        <div key={r.id} className="card p-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2"><span className="font-semibold">{r.qty} × {r.item}</span><ReqBadge s={r.status} /></div>
          <div className="text-xs text-ink-faint">{r.request_no} · {dateTime(r.created_at)}</div>
          {r.details ? <p className="mt-1 whitespace-pre-line text-sm text-ink-soft">{r.details}</p> : null}
          {r.response ? <div className="mt-3 rounded-xl bg-cream-100 p-3 text-sm"><div className="text-xs font-semibold uppercase tracking-wide text-ink-faint">Reply from the shop</div><p className="whitespace-pre-line">{r.response}</p></div> : null}
          <div className="mt-2 flex gap-3 text-sm">
            {r.product_id && r.status === "available" ? <Link to={`/p/${r.product_id}`} className="font-medium text-blush-700 underline">Order it now</Link> : null}
            {["new", "looking", "available"].includes(r.status) ? <button className="text-ink-soft underline" onClick={() => void cancel(r.id)}>Cancel request</button> : null}
          </div>
        </div>
      ))}
    </div>
  );
}

function DetailsTab({ onSaved }: { onSaved: () => Promise<void> }) {
  const { account } = useCustomer();
  const [f, setF] = useState({ full_name: account?.full_name ?? "", email: account?.email ?? "", address: account?.address ?? "", landmark: account?.landmark ?? "" });
  const [pw, setPw] = useState(""); const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null); const [pwMsg, setPwMsg] = useState<string | null>(null);
  const set = (k: keyof typeof f, v: string) => setF({ ...f, [k]: v });
  async function save(e: FormEvent) {
    e.preventDefault(); setErr(null); setBusy(true);
    const { error } = await shop.rpc("update_my_account", { p: f });
    setBusy(false);
    if (error) setErr(errMsg(error)); else await onSaved();
  }
  async function changePw(e: FormEvent) {
    e.preventDefault(); setPwMsg(null); setErr(null);
    if (pw.length < 8 || !/[A-Za-z]/.test(pw) || !/[0-9]/.test(pw)) { setErr("Password must be at least 8 characters, with letters and numbers."); return; }
    const { error } = await shop.auth.updateUser({ password: pw });
    if (error) setErr(errMsg(error)); else { setPw(""); setPwMsg("Password changed."); }
  }
  return (
    <div className="space-y-4">
      <form onSubmit={save} className="card space-y-3 p-4">
        <Field label="Full name"><input className="input" required minLength={2} maxLength={80} value={f.full_name} onChange={(e) => set("full_name", e.target.value)} /></Field>
        <Field label="Phone number" hint="This is your sign-in. To change it, contact the shop."><input className="input" disabled value={account?.phone ?? ""} /></Field>
        <Field label="Email (optional)"><input className="input" type="email" value={f.email} onChange={(e) => set("email", e.target.value)} /></Field>
        <Field label="Delivery address / area"><textarea className="input" rows={2} maxLength={300} value={f.address} onChange={(e) => set("address", e.target.value)} /></Field>
        <Field label="Nearest landmark"><input className="input" maxLength={120} value={f.landmark} onChange={(e) => set("landmark", e.target.value)} /></Field>
        <button className="btn-primary" disabled={busy}>{busy ? "Saving…" : "Save details"}</button>
      </form>
      <form onSubmit={changePw} className="card space-y-3 p-4">
        <div className="font-semibold">Change password</div>
        <Field label="New password" hint="At least 8 characters, with letters and numbers."><PasswordInput autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} /></Field>
        {pwMsg ? <Alert kind="ok">{pwMsg}</Alert> : null}
        <button className="btn-secondary" disabled={!pw}>Change password</button>
      </form>
      {err ? <Alert kind="error">{err}</Alert> : null}
    </div>
  );
}

export function RequestItem() {
  const { account, loading } = useCustomer();
  const { cat } = useStore();
  const [sp] = useSearchParams();
  const nav = useNavigate();
  const p = cat?.products.find((x) => x.id === sp.get("p"));
  const v = p?.variants.find((x) => x.id === sp.get("v"));
  const [f, setF] = useState({ item: "", details: "", qty: "1" });
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  if (loading || (sp.get("p") && !cat)) return <div className="py-24"><Spinner /></div>;
  const here = `/request${location.search}`;
  if (!account) return (
    <Card title="Request an item">
      <p className="text-ink-soft">Can't find what you need, or it's out of stock? Tell us and we'll try to get it for you. Sign in or create a free account so we can reply to you.</p>
      {p ? <p className="rounded-xl bg-cream-100 p-3 text-sm">You're asking for: <span className="font-semibold">{p.name}{v && p.variants.length > 1 ? ` (${v.name})` : ""}</span></p> : null}
      <Link to={`/account/sign-up?next=${encodeURIComponent(here)}`} className="btn-primary w-full py-3">Create an account</Link>
      <Link to={`/account/sign-in?next=${encodeURIComponent(here)}`} className="btn-secondary w-full py-3">I have an account, sign in</Link>
    </Card>
  );
  async function submit(e: FormEvent) {
    e.preventDefault(); setErr(null); setBusy(true);
    const { data, error } = await shop.rpc("submit_item_request", { p: { item: f.item, details: f.details, qty: Number(f.qty || 1), product_id: p?.id ?? null, variant_id: v?.id ?? null } });
    setBusy(false);
    if (error) setErr(errMsg(error)); else setDone((data as { request_no: string }).request_no);
  }
  if (done) return (
    <Card title="Request sent">
      <p className="text-ink-soft">Thank you. Your request <span className="font-semibold text-ink">{done}</span> has been sent to the shop. We'll reply in your account, and may call or WhatsApp you on {account.phone}.</p>
      <button className="btn-primary w-full" onClick={() => nav("/account", { replace: true })}>See my requests</button>
      <Link to="/shop" className="btn-secondary w-full">Keep shopping</Link>
    </Card>
  );
  return (
    <Card title="Request an item">
      <p className="text-sm text-ink-soft">Tell us what you're looking for. We'll check with our suppliers and reply to you.</p>
      <form onSubmit={submit} className="space-y-3">
        {p ? <div className="rounded-xl bg-cream-100 p-3 text-sm">Item: <span className="font-semibold">{p.name}{v && p.variants.length > 1 ? ` (${v.name})` : ""}</span></div>
          : <Field label="What are you looking for?"><input className="input" required minLength={2} maxLength={200} placeholder="e.g. Electric breast pump" value={f.item} onChange={(e) => setF({ ...f, item: e.target.value })} /></Field>}
        <Field label="Quantity"><input className="input w-32" type="number" min={1} max={1000} step={1} required value={f.qty} onChange={(e) => setF({ ...f, qty: e.target.value })} /></Field>
        <Field label="Details (optional)" hint="Brand, size, colour, age, or anything that helps us find the right one."><textarea className="input" rows={3} maxLength={1000} value={f.details} onChange={(e) => setF({ ...f, details: e.target.value })} /></Field>
        {err ? <Alert kind="error">{err}</Alert> : null}
        <button className="btn-primary w-full py-3 text-base" disabled={busy}>{busy ? "Sending…" : "Send request"}</button>
      </form>
    </Card>
  );
}
