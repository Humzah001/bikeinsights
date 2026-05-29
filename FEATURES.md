# My Bike Insights — Feature list

A multi-tenant web app for **bike rental shops**: fleet and weekly rent tracking, repairs, expenses, analytics, and a **public QR-facing catalog** for bikes marked available.

---

## Marketing & first visit

- **Landing page** (`/`) — product overview, sections (features, preview, testimonials, pricing, FAQ, contact).
- **Lead capture** — contact / interest form (`/api/lead`).
- **Theme** — light / dark / system appearance on marketing and app chrome.

---

## Authentication & access

- **Login** — session-based access to the dashboard (`/login`).
- **Supabase-backed auth** — callback route for OAuth / magic flows (`/auth/callback`) where configured.
- **Workspace invites** — accept invite flow (`/invite/accept`) with supporting API (`/api/auth/accept-invite`, bootstrap, touch).

---

## Multi-tenancy (workspaces)

- Data is scoped by **tenant (workspace)**.
- **Platform admin** (`/platform-admin`) — manage tenants, trials, invitations; tenant and member APIs under `/api/platform-admin/*`.

---

## Dashboard

- **Home dashboard** (`/dashboard`) — KPIs, revenue / expenses / profit views, month navigation, bike and rental summaries (idle bikes, earning this week, etc.).
- **Notifications surfacing** — integration with rent-due and reminder-style signals.

---

## Fleet — bikes

- **Bike list** (`/bikes`) — all bikes with status, rent lines, quick context.
- **Add / edit / delete bike** — full CRUD (`/bikes/add`, `/bikes/[id]/edit`, `/bikes/[id]/delete`).
- **Bike detail** (`/bikes/[id]`) — profile, purchase info, weekly rent presentation, link to rentals and repairs.
- **Statuses** — available, rented, under repair, retired.
- **Flexible weekly pricing — rent packages** — multiple named tiers per bike; each package can define:
  - **Weekly rate**, title, description
  - **Battery count** and **capacity (Wh)** per slot
  - **Estimated range (km)** per package
- **E-bike / sizing fields** — tyre size, frame/height (cm), motor power (W); shown on listings and public pages.
- **Notes** — free-text description (used on public fleet cards/details).
- **Legacy image path** — optional uploaded filename; **modern gallery** below.

### Media gallery (Supabase Storage)

- **Images and videos** per bike — sort order, signed URLs for viewing.
- **APIs** — list/create/delete media, presigned upload (`/api/bikes/[id]/media/*`, `presign`).
- **UI** — upload, reorder, gallery on bike cards and detail.

---

## Rentals

- **Rental list** (`/rentals`) — filter and inspect contracts.
- **Add rental** (`/rentals/add`) — start date, end date, weeks, weekly rate, customer details, **deposit**, payment status.
- **Rental detail** (`/rentals/[id]`) — schedule, **weekly payments** (record payments, due dates, FIFO-style attribution), deposit refund flag, notes.
- **Edit rental** (`/rentals/[id]/edit`).
- **Pending payments** (`/rentals/pending`) — outstanding / partial rent.
- **Collected rent** (`/collected-rent`) — history of recorded rent collections.
- **Rental payment log** — typed payment rows (weekly, manual, settlement, initial, adjustment) with due dates where applicable.

---

## Repairs

- **Repair list** (`/repairs`) — by bike, cost, status, shop.
- **Add / edit repair** (`/repairs/add`, `/repairs/[id]/edit`).
- **Statuses** — pending, in progress, completed.

---

## Expenses

- **Expense list** (`/expenses`) — categorized operational costs.
- **Add expense** (`/expenses/add`) — categories (e.g. fuel, storage, insurance, accessories, cleaning, other).

---

## Analytics

- **Analytics** (`/analytics`) — charts and aggregates over rentals, repairs, expenses, and fleet (trends, comparisons).

---

## Notifications

- **In-app notifications** (`/notifications`) — mark read; types include rent overdue, due soon, repair due, payment pending, week rent pending.
- **APIs** — list, per-item update, mark-all-read.
- **Email-style reminders** — optional outbound (`/api/notify/reminder`, `NOTIFICATION_FROM_EMAIL` when configured).

---

## Public fleet (QR — no login)

- **Fleet QR** (`/fleet-qr`) — tenant-only page; generates **public URL + QR** for the shop’s “available bikes” page.
- **Public catalog** (`/p/fleet/[tenantId]`) — cards for bikes with status **available**; description, name, motor, packages/prices, link to detail.
- **Public bike detail** (`/p/fleet/[tenantId]/[bikeId]`) — hero media, description, specs, **choose package** (with battery/range callouts), gallery, sticky summary.
- **Guest theming** — appearance for these pages uses a **separate** stored preference from the main app (`bikeinsights-public-fleet-theme`); supports scoped light/dark.
- **Retail-style highlights** — optional high-contrast styling for battery, capacity, and range on public views.

---

## Settings

- **Business profile** — business name, owner name.
- **Workspace defaults** — **currency symbol**, **default weekly rate** for new flows.
- **Data backup** — download ZIP of **CSV exports** (bikes, rentals, repairs, expenses, notifications).

---

## REST APIs (summary)

- **Auth** — login, logout, bootstrap, touch, accept-invite.
- **Bikes & media** — bikes CRUD, upload helper, media CRUD + presign.
- **Rentals, repairs, expenses** — CRUD where exposed.
- **Tenant settings** — PATCH workspace prefs.
- **Notifications** — list and mark read.
- **Platform admin** — tenants, invitations, member removal.
- **Lead** — public marketing form.
- **Reminders** — notify cron/hook.

---

## Technical foundations

- **Next.js (App Router)** — server components + API routes.
- **Supabase** — database and storage (see `supabase/migrations/` for schema evolution).
- **Iron Session** (or equivalent session pattern in repo) for authenticated dashboard routes.
- **Responsive UI** — shared component library (cards, tables, forms, dialogs), charts (Recharts) on dashboard/analytics.

---

*This list reflects the codebase as structured by routes and main modules. For environment setup and deployment, see `README.md`.*
