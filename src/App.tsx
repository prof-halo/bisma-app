import { Navigate, Route, Routes } from "react-router-dom";
import { IdleGuard, useAuth } from "./lib/auth";
import { Spinner } from "./components/ui";
import Login from "./pages/Login";
import Setup from "./pages/Setup";
import ForgotPassword from "./pages/ForgotPassword";
import ResetPassword from "./pages/ResetPassword";
import Layout from "./pages/manage/Layout";
import Dashboard from "./pages/manage/Dashboard";
import Notifications from "./pages/manage/Notifications";
import Users from "./pages/manage/Users";
import Settings from "./pages/manage/Settings";
import Audit from "./pages/manage/Audit";
import Profile from "./pages/manage/Profile";
import Products from "./pages/manage/Products";
import ProductForm from "./pages/manage/ProductForm";
import ProductDetail from "./pages/manage/ProductDetail";
import Inventory from "./pages/manage/Inventory";
import type { ReactNode } from "react";

function Need({ perm, children }: { perm: string | string[]; children: ReactNode }) {
  const { can } = useAuth();
  const ok = Array.isArray(perm) ? perm.some(can) : can(perm);
  return ok ? <>{children}</> : <Navigate to="/manage" replace />;
}

export default function App() {
  const { session, user, loading, error } = useAuth();
  if (loading) return <div className="pt-24"><Spinner /></div>;
  const signedIn = !!session && !!user;
  return (
    <>
      <IdleGuard />
      <Routes>
        {/* The public storefront arrives in Phase 4 at "/". Until then "/" opens the management app. */}
        <Route path="/" element={<Navigate to="/manage" replace />} />
        <Route path="/setup" element={<Setup />} />
        <Route path="/forgot-password" element={<ForgotPassword />} />
        <Route path="/reset-password" element={<ResetPassword />} />
        <Route path="/login" element={signedIn ? <Navigate to="/manage" replace /> : <Login notice={session ? error : null} />} />
        <Route path="/manage" element={signedIn ? <Layout /> : <Navigate to="/login" replace />}>
          <Route index element={<Dashboard />} />
          <Route path="notifications" element={<Notifications />} />
          <Route path="profile" element={<Profile />} />
          <Route path="users" element={<Need perm="users.manage"><Users /></Need>} />
          <Route path="settings" element={<Need perm={["settings.manage", "categories.manage"]}><Settings /></Need>} />
          <Route path="audit" element={<Need perm="audit.view"><Audit /></Need>} />
          <Route path="products" element={<Need perm={["products.create", "products.edit", "inventory.view", "sales.record"]}><Products /></Need>} />
          <Route path="products/new" element={<Need perm="products.create"><ProductForm /></Need>} />
          <Route path="products/:id" element={<Need perm={["products.create", "products.edit", "inventory.view", "sales.record"]}><ProductDetail /></Need>} />
          <Route path="products/:id/edit" element={<Need perm="products.edit"><ProductForm /></Need>} />
          <Route path="inventory/*" element={<Need perm="inventory.view"><Inventory /></Need>} />
          <Route path="*" element={<Navigate to="/manage" replace />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </>
  );
}
