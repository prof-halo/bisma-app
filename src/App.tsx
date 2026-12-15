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
import POS from "./pages/manage/POS";
import Payments from "./pages/manage/Payments";
import { SaleDetail, SalesList } from "./pages/manage/Sales";
import { CustomerDetail, CustomersList } from "./pages/manage/Customers";
import { PurchaseDetail, PurchaseForm, PurchasesList, Suppliers } from "./pages/manage/Purchases";
import { Deliveries, OrderDetail, OrderEntry, OrdersList } from "./pages/manage/Orders";
import { StoreProvider } from "./store/data";
import StoreLayout from "./store/StoreLayout";
import { Catalogue, Home, ProductPage } from "./store/Shop";
import { Cart, Checkout, OrderStatus, TrackForm } from "./store/Checkout";
import Expenses from "./pages/manage/Expenses";
import Reports from "./pages/manage/Reports";
import Marketing from "./pages/manage/Marketing";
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
        <Route element={<StoreProvider><StoreLayout /></StoreProvider>}>
          <Route path="/" element={<Home />} />
          <Route path="/shop" element={<Catalogue />} />
          <Route path="/p/:id" element={<ProductPage />} />
          <Route path="/cart" element={<Cart />} />
          <Route path="/checkout" element={<Checkout />} />
          <Route path="/track" element={<TrackForm />} />
          <Route path="/order/:no" element={<OrderStatus />} />
        </Route>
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
          <Route path="payments" element={<Need perm={["reports.financial", "orders.verify_payment"]}><Payments /></Need>} />
          <Route path="pos" element={<Need perm="sales.record"><POS /></Need>} />
          <Route path="sales" element={<Need perm={["sales.record", "sales.view_all", "reports.sales"]}><SalesList /></Need>} />
          <Route path="sales/:id" element={<SaleDetail />} />
          <Route path="customers" element={<Need perm={["customers.manage", "customers.payments"]}><CustomersList /></Need>} />
          <Route path="customers/:id" element={<Need perm={["customers.manage", "customers.payments"]}><CustomerDetail /></Need>} />
          <Route path="purchases" element={<Need perm={["purchases.record", "suppliers.payments"]}><PurchasesList /></Need>} />
          <Route path="purchases/new" element={<Need perm="purchases.record"><PurchaseForm /></Need>} />
          <Route path="purchases/:id" element={<Need perm={["purchases.record", "suppliers.payments"]}><PurchaseDetail /></Need>} />
          <Route path="suppliers" element={<Need perm={["suppliers.manage", "purchases.record", "suppliers.payments"]}><Suppliers /></Need>} />
          <Route path="orders" element={<Need perm={["orders.manage", "orders.enter", "deliveries.manage", "reports.sales"]}><OrdersList /></Need>} />
          <Route path="orders/new" element={<Need perm="orders.enter"><OrderEntry /></Need>} />
          <Route path="orders/:id" element={<Need perm={["orders.manage", "orders.enter", "deliveries.manage", "reports.sales"]}><OrderDetail /></Need>} />
          <Route path="deliveries" element={<Need perm="deliveries.manage"><Deliveries /></Need>} />
          <Route path="expenses" element={<Need perm={["expenses.record", "expenses.view_all", "expenses.approve"]}><Expenses /></Need>} />
          <Route path="reports" element={<Need perm={["reports.financial", "reports.sales", "customers.payments", "suppliers.payments"]}><Reports /></Need>} />
          <Route path="marketing" element={<Need perm="marketing.share"><Marketing /></Need>} />
          <Route path="inventory/*" element={<Need perm="inventory.view"><Inventory /></Need>} />
          <Route path="*" element={<Navigate to="/manage" replace />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </>
  );
}
