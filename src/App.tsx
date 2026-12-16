import { Navigate, Route, Routes } from "react-router-dom";
import { IdleGuard, useAuth } from "./lib/auth";
import { Spinner } from "./components/ui";
import Login from "./pages/Login";
import Setup from "./pages/Setup";
import ForgotPassword from "./pages/ForgotPassword";
import ResetPassword from "./pages/ResetPassword";
import { StoreProvider } from "./store/data";
import StoreLayout from "./store/StoreLayout";
import { Catalogue, Home, ProductPage } from "./store/Shop";
import { Cart, Checkout, OrderStatus, TrackForm } from "./store/Checkout";
import { AccountHome, RequestItem, SignIn, SignUp } from "./store/Account";
import { CustomerProvider } from "./lib/customer";
import { lazy, Suspense, type ReactNode } from "react";
const Layout = lazy(() => import("./pages/manage/Layout"));
const Dashboard = lazy(() => import("./pages/manage/Dashboard"));
const Notifications = lazy(() => import("./pages/manage/Notifications"));
const Users = lazy(() => import("./pages/manage/Users"));
const Settings = lazy(() => import("./pages/manage/Settings"));
const Audit = lazy(() => import("./pages/manage/Audit"));
const Profile = lazy(() => import("./pages/manage/Profile"));
const Products = lazy(() => import("./pages/manage/Products"));
const ProductForm = lazy(() => import("./pages/manage/ProductForm"));
const ProductDetail = lazy(() => import("./pages/manage/ProductDetail"));
const Inventory = lazy(() => import("./pages/manage/Inventory"));
const POS = lazy(() => import("./pages/manage/POS"));
const Payments = lazy(() => import("./pages/manage/Payments"));
const SaleDetail = lazy(() => import("./pages/manage/Sales").then((m) => ({ default: m.SaleDetail })));
const SalesList = lazy(() => import("./pages/manage/Sales").then((m) => ({ default: m.SalesList })));
const CustomerDetail = lazy(() => import("./pages/manage/Customers").then((m) => ({ default: m.CustomerDetail })));
const CustomersList = lazy(() => import("./pages/manage/Customers").then((m) => ({ default: m.CustomersList })));
const PurchaseDetail = lazy(() => import("./pages/manage/Purchases").then((m) => ({ default: m.PurchaseDetail })));
const PurchaseForm = lazy(() => import("./pages/manage/Purchases").then((m) => ({ default: m.PurchaseForm })));
const PurchasesList = lazy(() => import("./pages/manage/Purchases").then((m) => ({ default: m.PurchasesList })));
const Suppliers = lazy(() => import("./pages/manage/Purchases").then((m) => ({ default: m.Suppliers })));
const Deliveries = lazy(() => import("./pages/manage/Orders").then((m) => ({ default: m.Deliveries })));
const OrderDetail = lazy(() => import("./pages/manage/Orders").then((m) => ({ default: m.OrderDetail })));
const OrderEntry = lazy(() => import("./pages/manage/Orders").then((m) => ({ default: m.OrderEntry })));
const OrdersList = lazy(() => import("./pages/manage/Orders").then((m) => ({ default: m.OrdersList })));
const Expenses = lazy(() => import("./pages/manage/Expenses"));
const Reports = lazy(() => import("./pages/manage/Reports"));
const Marketing = lazy(() => import("./pages/manage/Marketing"));
const Income = lazy(() => import("./pages/manage/Income"));
const CashUp = lazy(() => import("./pages/manage/CashUp"));
const Attendance = lazy(() => import("./pages/manage/Attendance"));
const Requests = lazy(() => import("./pages/manage/Requests"));
const Backup = lazy(() => import("./pages/manage/Backup"));
const AppDownload = lazy(() => import("./pages/AppDownload"));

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
      <Suspense fallback={<div className="pt-24"><Spinner /></div>}>
      <Routes>
        <Route element={<StoreProvider><CustomerProvider><StoreLayout /></CustomerProvider></StoreProvider>}>
          <Route path="/" element={<Home />} />
          <Route path="/shop" element={<Catalogue />} />
          <Route path="/p/:id" element={<ProductPage />} />
          <Route path="/cart" element={<Cart />} />
          <Route path="/checkout" element={<Checkout />} />
          <Route path="/track" element={<TrackForm />} />
          <Route path="/order/:no" element={<OrderStatus />} />
          <Route path="/account" element={<AccountHome />} />
          <Route path="/account/sign-in" element={<SignIn />} />
          <Route path="/account/sign-up" element={<SignUp />} />
          <Route path="/request" element={<RequestItem />} />
        </Route>
        <Route path="/app" element={<AppDownload />} />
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
          <Route path="requests" element={<Need perm={["orders.manage", "orders.enter"]}><Requests /></Need>} />
          <Route path="deliveries" element={<Need perm="deliveries.manage"><Deliveries /></Need>} />
          <Route path="expenses" element={<Need perm={["expenses.record", "expenses.view_all", "expenses.approve"]}><Expenses /></Need>} />
          <Route path="reports" element={<Need perm={["reports.financial", "reports.sales", "customers.payments", "suppliers.payments"]}><Reports /></Need>} />
          <Route path="income" element={<Need perm={["income.record", "income.view_all", "reports.financial"]}><Income /></Need>} />
          <Route path="cash-up" element={<Need perm={["cashup.submit", "cashup.review"]}><CashUp /></Need>} />
          <Route path="attendance" element={<Attendance />} />
          <Route path="backup" element={<Need perm="settings.manage"><Backup /></Need>} />
          <Route path="marketing" element={<Need perm="marketing.share"><Marketing /></Need>} />
          <Route path="inventory/*" element={<Need perm="inventory.view"><Inventory /></Need>} />
          <Route path="*" element={<Navigate to="/manage" replace />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      </Suspense>
    </>
  );
}
