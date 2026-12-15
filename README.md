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
| `src/pages/manage/` | Management dashboard (CEO and employee) |
| `src/lib/auth.tsx` | Session, permissions, automatic sign-out after inactivity |

## Roles and permissions

Two roles exist: **CEO** (every permission) and **Employee** (shop operations only). The CEO can grant or remove any
individual permission per employee in *Users & permissions*. Permissions are enforced in the database (`has_perm()` in
RLS policies and functions), not only in the screens. Sensitive permissions (cost prices, profit, expenses totals, user
admin, audit log, settings) are off for employees by default.

## Setup (new environment)

1. Create a Supabase project. Run every file in `supabase/migrations/` in order (SQL editor or `supabase db push`).
2. Deploy the Edge Function: `supabase functions deploy admin-users`. Optional secret: `STAFF_LOGIN_DOMAIN` (default `staff.bisma.app`).
3. Create a one-time setup code for the first CEO:
   `update business_settings set setup_code_hash = encode(digest('YOUR-CODE', 'sha256'), 'hex') where id = 1;`
4. In Supabase Auth settings: set the Site URL to the live app URL and add `<site>/reset-password` to the redirect URLs.
5. Copy `.env.example` to `.env` (local) or set the same variables in Netlify, then `npm install && npm run build`.
6. Open the app, choose **create the CEO account**, enter the setup code. Then add the employee in *Users & permissions*.

## Tests

`npm run test:db` creates a temporary Postgres, applies every migration over a small Supabase auth stand-in, and runs the
SQL tests (permissions, RLS, audit trail, and later the stock and money rules).

## Phases

1. Foundation — branding, auth, roles, permissions, RLS, audit, settings, dashboard shell ✅
2. Products and inventory
3. Sales (POS) and purchases
4. Online storefront and orders
5. Financial management
6. Marketing and analytics
7. Testing and deployment
