# BISMA Management System

Shop management and online store for **Bisma Baby and Mother Care Shop** (Ghana, GHS).

Built on the same foundation as the Leo-Ahema Ventures app:

- **Web app (installable PWA):** React 18 + TypeScript + Vite + Tailwind CSS. Hosted on Netlify (`npm run build` → `dist/`).
- **Backend:** Supabase — Postgres with row-level security on every table, business rules in database functions,
  Supabase Auth for logins, Supabase Storage for product photos, and the `admin-users` Edge Function for account management.
- Only the Supabase URL and the publishable key are used in the browser. The service-role key lives only in the Edge Function.

## Layout

| Path | What |
|---|---|
| `supabase/migrations/` | Database schema, permissions, RLS and business functions, in order |
| `supabase/functions/admin-users/` | Create employees, reset passwords, activate/deactivate, first CEO setup |
| `supabase/tests/` | SQL tests run against a throwaway local Postgres (`npm run test:db`) |
| `supabase/functions/paystack-webhook/` | Card / MoMo gateway webhook. **Not configured or tested** (needs Paystack keys) |
| `supabase/cron.sql` | Hourly order expiry and daily expiry / supplier-due alerts (run once after enabling pg_cron) |
| `src/store/` | Public online shop: catalogue, product page, cart, checkout, order tracking |
| `src/pages/manage/` | Management dashboard (CEO and employee) |
| `src/lib/exports.ts` | Excel and PDF exports (libraries load only when used) |
| `src/lib/auth.tsx` | Session, permissions, automatic sign-out after inactivity |

## Roles and permissions

Three roles exist: **Administrator** (every permission; the first account, made with the setup code), **CEO** (the business
owner: every business screen, report and approval, but not user accounts, permissions or system settings) and **Employee**
(shop operations only). The Administrator creates CEO and employee logins and can grant or remove any individual permission
per person in *Users & permissions*. Permissions are enforced in the database (`has_perm()` in
RLS policies and functions), not only in the screens. Sensitive permissions (cost prices, profit, expenses totals, user
admin, audit log, settings) are off for employees by default.

## Setup (new environment)

1. Create a Supabase project. Run every file in `supabase/migrations/` in order (SQL editor or `supabase db push`).
2. Deploy the Edge Function: `supabase functions deploy admin-users`. Optional secret: `STAFF_LOGIN_DOMAIN` (default `staff.bisma.app`).
3. Create a one-time setup code for the first CEO:
   `update business_settings set setup_code_hash = encode(digest('YOUR-CODE', 'sha256'), 'hex') where id = 1;`
4. In Supabase Auth settings: set the Site URL to the live app URL and add `<site>/reset-password` to the redirect URLs.
5. Copy `.env.example` to `.env` (local) or set the same variables in Netlify, then `npm install && npm run build`.
6. Open the app, choose **create the Administrator account**, enter the setup code. Then add the CEO and employee logins in *Users & permissions*.
7. In *Settings*: business phone, WhatsApp, address, the MoMo number and name customers pay to, optional bank details,
   delivery fee, how long unpaid website orders hold stock, and the expense amount above which the CEO must approve.
8. Enable the `pg_cron` extension and run `supabase/cron.sql` once, so unpaid website orders are released after the hold time
   and expiry / supplier-due alerts are raised daily.

## What works without any extra service

- Shop sales (POS) with cash, MoMo, bank and card recorded manually, split payments, credit, receipts (print, share, WhatsApp).
- Online orders: the customer pays by MoMo or bank transfer and sends the transaction ID; the CEO checks the statement and
  confirms it in *Payments*. An order is never marked paid because a customer reached a page.
- In-app notifications (bell in the dashboard) for low stock, new orders, payments to confirm, expenses to approve, failed deliveries.

## Back-office features from the Leo-Ahema app (migration 0007)

- **Income** (*Income*): money that is not from selling products (services, commission, rent received). It counts in profit
  and loss. "Owner capital added" counts in the cash-up but not as profit. Only the CEO can void an entry.
- **Daily cash-up** (*Cash-up*): at closing, staff enter the cash and Mobile Money taken that day. The database works out what the
  records say should be there (customer payments + other income − expenses − supplier payments and refunds) and marks the day
  balanced, short or over. Staff don't see the expected figure until they submit. The CEO is notified of gaps, can add a note,
  or reopen the day so it is counted again.
- **Monthly sales target** (dashboard card): the CEO sets a target; the card shows progress, the pace line for today, and the
  amount needed per day.
- **Attendance**: everyone can clock in and out once a day from the dashboard; the CEO sees everyone's times and hours.
- **Data backup** (*Data backup*, CEO): downloads every record as one Excel file, one sheet per table.

## Android and Windows apps

Same approach as the Leo-Ahema app: both apps open the live site (https://bisma-app-3et.pages.dev/manage) in their own window, so screen changes reach them without reinstalling.

- **Android** (`android/`, `capacitor.config.ts`): Capacitor wrapper. The *Android APK* workflow builds it on every change to those files and publishes `bisma.apk` as the GitHub release `latest-apk`. Optional secrets `ANDROID_KEYSTORE_B64` and `ANDROID_KEYSTORE_PASSWORD` give a permanent signing key so updates install over old versions; without them each build uses a throwaway debug key and phones must uninstall first.
- **Windows** (`desktop/`): Electron wrapper. The *Windows installer* workflow builds `BISMA-Setup.exe` and publishes it as the release `latest-windows`.
- **iPhone / other computers**: the installable web app (PWA): Safari > Share > Add to Home Screen, or the install icon in Chrome/Edge.
- The page `/app` ("Get the app", linked from the login page and the sidebar) has the download buttons, install steps and an Install button where the browser offers one.
- Release downloads only work for everyone while this repository is public.
- New logo? `node scripts/make-android-icons.mjs` redraws the Android icons and splash screens from `public/icon.svg`.

## Not configured yet

- **Paystack** (card / MoMo collected automatically): the webhook code exists but has not been connected or tested. It needs
  `PAYSTACK_SECRET_KEY` as a Supabase secret, the function deployed, its URL added in the Paystack dashboard, and a test payment.
  Until then the checkout offers MoMo / bank transfer with manual confirmation (and pay on delivery if allowed in Settings).
- **SMS / email / WhatsApp messages sent by the system**: none are sent automatically. WhatsApp buttons open a pre-filled chat
  on the staff member's or customer's own phone.

## Money and stock rules (enforced in the database)

- Stock changes only through recorded movements (sale, purchase receipt, adjustment, reservation, return). The ledger cannot be
  edited or deleted; mistakes are reversed with a new movement. Stock can never go below zero.
- Cost is the weighted average of purchase costs (including landed costs). Cost of goods sold is fixed at the moment of sale.
- Website orders reserve stock immediately; it is released if the order is cancelled or not paid in time, and deducted once
  when the order is completed (which also records the sale).
- Profit and loss: revenue after discounts − cost of goods sold = gross profit; + delivery fees − approved expenses − stock
  written off = net profit. Voided sales and voided or rejected expenses are left out.
- Prices always come from the database; the browser cannot set its own price. Discounts and wholesale prices need permission.

## Tests

`npm run test:db` creates a temporary Postgres, applies every migration over a small Supabase auth stand-in, and runs the
SQL tests: permissions, RLS on every table, audit trail, stock ledger and weighted-average cost, sales, credit, purchases,
online orders and reservations, payments, expenses and profit and loss, other income, cash-ups, sales targets and attendance (255 checks).

`npm run build` type-checks and builds the app.

## Phases

1. Foundation — branding, auth, roles, permissions, RLS, audit, settings, dashboard shell ✅
2. Products and inventory — variants, camera photos, stock ledger, adjustments with approval, valuation, alerts ✅
3. Sales (POS) and purchases — receipts, split and credit payments, customers, suppliers, receiving, supplier payments ✅
4. Online storefront and orders — shop, checkout, tracking, order centre, staff-entered orders, deliveries with proof ✅
5. Financial management — expenses with approval, profit and loss, sales reports, debts, payables ✅
6. Marketing and analytics — promotional images, revenue chart, Excel and PDF exports ✅
7. Testing and deployment — database tests ✅; deployment waits for the Supabase project
