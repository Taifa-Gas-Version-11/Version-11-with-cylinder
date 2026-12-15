# DREAMS TAIFA GAS SYSTEM

Sign-in, password reset, and an operations dashboard backed by Supabase. GitHub Pages publishes the `main` branch from the repository root.

## Backend

The backend targets the Supabase project configured in `supabase-config.js`. It provides a shared, immutable stock-movement ledger, inventory counts, scoped reports, row-level security, and the `manage-users` Edge Function. The operations page uses the signed-in Supabase session; the role switcher only exposes roles assigned to that user. The demo accounts and role selector in the attached HTML prototype are not used in production.

Roles are `md`, `coo`, `regional_manager`, `branch_manager`, `storekeeper`, `sales_officer`, `route_sales`, `truck_sales`, and `accountant`. A user can hold more than one role, but access follows the currently selected role. The supplied assignments apply only after email confirmation: `yelyuta@gmail.com` is MD; `cooibradreams@gmail.com` is COO; `luhwago92@gmail.com` is regional manager for Tabora; `emangistu@gmail.com` is regional manager for Nzega; and `mwangazaconsultants@gmail.com` is sales officer at Nzega. Other signups remain inactive until an administrator assigns a role.

Regional managers get aggregated reports for their jurisdiction but cannot read the raw movement ledger. Sales officers can read sales at their assigned post; route and truck sales users can read only movements they entered. Storekeepers post receipts, issues, and transfers; sales roles post sales; branch managers and storekeepers record physical counts. Only MD/COO can see costs, gross margin, user administration, and the audit log. Admins do not post stock movements. Negative stock is blocked and saved movements cannot be edited or deleted.

Deploy the backend from this repository with the Supabase CLI:

```sh
supabase login
supabase link --project-ref uiqqsipuxlyycltwezya
supabase db push
supabase secrets set SITE_URL=https://taifa-gas-version-11.github.io/Version-11-with-cylinder/ ALLOWED_ORIGIN=https://taifa-gas-version-11.github.io
supabase functions deploy manage-users
```

Supabase supplies `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` to Edge Functions. Keep the service-role key in Supabase secrets only; never put it in `supabase-config.js` or this repository. Enable the Email provider, set the Supabase Site URL to the site URL above, and allow both that URL and its `reset-password.html` URL under Authentication → URL Configuration. Configure SMTP for reliable production delivery.

Also add `https://taifa-gas-version-11.github.io/Version-11-with-cylinder/operations.html` to the allowed redirect URLs for authentication. Use the Supabase CLI project ref and callback URLs as shown; do not put server secrets in GitHub Pages.

The schema seeds the `Tabora` and `Nzega` posts and cylinder catalogue/prices, but it does **not** load the sample stock, counts, or simulated transactions from the prototype. Opening stock is initially zero. Enter physically verified balances in `opening_stock` before recording sales; a sale with insufficient stock is rejected.

The `movements` table is the source of truth for stock and sales; `v_stock`, `v_sales_daily`, `v_margin_daily`, and `v_reconciliation` are derived views. `get_sales_report` returns date-filtered sales totals to MD/COO, accountants, and regional managers (scoped to the manager's jurisdiction). `build_daily_reports()` is available to the service role; enable Supabase `pg_cron` and schedule it if persistent daily report snapshots are needed.

The operations page exposes movement/count entry, reports, and admin user management. Sign in as an active MD or COO, open **Access and audit**, enter an email and role/scope, then choose **Invite user**. Repeat for each recipient. The five specified email addresses receive their initial roles after confirming their invitations. MD/COO can also assign roles, revoke/restore access, delete accounts, and send reset emails. Passwords are never visible to administrators. `manage-users` validates the caller's session and active MD/COO role before using its server-only service key; that key is never sent to the browser.

## Frontend setup

The browser uses the project's public publishable key in `supabase-config.js`; publishable keys are intended for browser use. The sign-in and password-reset flows require the Supabase JavaScript client and do not submit passwords as GET requests.

To enable Google sign-in, enable the Google provider and configure its OAuth client ID and secret in Supabase. Add `https://uiqqsipuxlyycltwezya.supabase.co/auth/v1/callback` as an authorized redirect URI in Google Cloud; keep the OAuth client secret in Supabase, not this repository.

## Local preview

Open `index.html` directly or run:

```sh
python3 -m http.server 4173
```
