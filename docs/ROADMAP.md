# Roadmap

Each phase ships working code, migrations, automated tests and setup commands. A phase starts only
when the previous one is accepted.

Status (build plan in [PHASES.md](PHASES.md)): Phases 1 to 5 are implemented. Phase 4 added the
points ledger, levels, leaderboards, testimonials and group spaces; Browse lists members and the
connections members chose to list with consent. Phase 5 added the /admin and /superadmin areas:
member verification and blocking, reports and moderation queues (asks, chat messages,
testimonials, Browse listings, members) with take-down and the spam penalty, platform
announcements, support tickets, company management (edit, verify, aliases, merge duplicates),
editable lookup lists, admin management, and an overview with platform numbers. Plans, prices,
coupons, payment methods and the manual payment queue are built with payments in Phase 8;
analytics graphs in Phase 7. Not yet built: company profile details (services, GST), group chat,
joining a group by invite, and optional AI parsing in the Magic Ask box.

Phase 6 (in progress), parts A to C are built: the cards module (9 tables), the public card at
/u/username (call, WhatsApp, email, SMS, directions, vCard, QR, share, UPI QR and bank details,
badges, level, testimonials, services, products with a PDF catalogue, gallery, video, lead form,
appointment booking in IST), the owner pages /card, /card/inbox and /card-preview, and tap and
view counts. The theme engine is one zod-validated theme JSON format (`packages/shared`
card-theme.ts) drawn by one renderer (`apps/web/src/components/card`): 7 layouts, header
options, 7 background types, effects (tilt, parallax, glass, flip, rotate, floating depth, hover,
scroll reveal), component variants, scoped custom CSS, and a lazy-loaded Three.js scene that is
skipped with reduced motion, on weak devices or without WebGL. 20 launch themes plus 3 festival
themes are seeded with preview images and demo content, browsable at /themes.

Phase 6 parts D to G are built too. D: the member design editor at /card/design (split screen
with phone and desktop preview, one-tap theme switch that keeps content, colours with palettes,
fonts, sizes, buttons, corners, shadows, cover, background image or video uploads, drag-and-drop
sections, layout, avatar, effects, 3D settings, custom CSS, undo and redo, reset to theme
default, autosaved drafts, preview before publish, My Themes with duplicate). E: the admin theme
builder at /admin/card-themes (create blank or from a copy, visual and JSON editing, import and
export, validation, automatic versions with restore, category, tags, free or premium, publish,
unpublish, feature, usage counts); themes live in the database, so no deployment is needed. F:
NFC, metal and embossed card orders at /card/orders (design from the card theme or uploaded
artwork, bulk orders for companies and chapters with a discount, delivery address), admin
tracking at /admin/card-orders (paid, printing, shipped with tracking, delivered), NFC chips that
open /t/<code> so the card behind a chip can be swapped, tap counts. G: daily views, taps, saves
and leads with sources and devices on /card/inbox, the admin card and theme usage report at
/admin/card-report, and Pro gating of premium themes and Pro edits. Until paid plans exist
(Phase 8), Pro comes from the cards.pro permission or the "Pro for everyone" setting; the
PLAN_ENTITLEMENTS contract lets the payments module take over. Order payment is confirmed by an
admin until online payments arrive in Phase 8. Apple and Google Wallet passes need the
platform's developer certificates.

Phase 7 (in progress), parts A and B are built. A: a new `analytics` module stores append-only
analytics_events from the domain events of every module (card views and taps with source,
device, city from the proxy and a salted daily visitor hash; inquiries, appointments, chat
messages with reply times, Gives, Asks, matches, introductions, referrals, business closed with
value, testimonials, points, level changes, registrations and logins). Bots are not counted;
visitors who send Do Not Track or Global Privacy Control are counted without a visitor hash or
city. A BullMQ job rolls events up into daily_stats every two minutes (India time days,
idempotent rebuilds, platform totals). B: the member dashboard on /dashboard (Recharts): KPI
tiles with change against the previous period, card performance (views and unique visitors,
contact actions, sources, devices, top cities, funnel), inquiries with search, status filter and
CSV, appointments, chat counts and average reply time, referrals per month and the introduction
funnel, business value, success rate, top partners, testimonials, points with level progress and
city rank, network numbers with profile completeness, best time to share, suggestions and
monthly goals; 7/30/90-day and custom ranges, comparison, CSV export, Save as PDF, a weekly
email report, refresh every minute, results cached in Redis for a minute. Phase 7 parts C and D are
built too. C: /admin/analytics for admins (analytics.platform): member growth, daily and
monthly active members (one "active today" event per member per day from sign-in or session
refresh) and stickiness, asks, match rate, introductions, introduction success rate, deals and
business value (each deal counted once), chats, card views and actions, moderation and support
queues, theme usage, card and NFC orders by status, city and group leaderboards, and group,
city and chapter reports for verified members. Super Admins (analytics.export) download the
platform and group reports as CSV. D: card owners can switch visit counting off or let visitors
choose "Do not count my visits"; tests cover event tracking, rollup accuracy, permissions and
speed (dashboards from rollups under 500 ms, cached ones under 100 ms).

Phase 8 is built in three parts. Part 1 is done: a `payments` module with plans (Free, Pro
monthly ₹499, Pro yearly ₹4,999; prices exclude GST), subscriptions (purchase, one free trial per
plan tier, plans given by Super Admins, stop at period end, expiry), coupons (percent or flat,
expiry, total and per-member limits, plans, minimum amount, usage report; 100% coupons make the
order free), checkout with pluggable payment providers (free, manual bank transfer, UPI, cash or
cheque with an admin approval queue, and Razorpay shown only when switched on and set up, with
signature-checked checkout and webhook), refunds, GST tax invoices as PDF (CGST and SGST in the
seller's state, IGST otherwise; gapless numbers per financial year) and emails at every step.
Pages: /pricing, /billing, /checkout, /billing/orders/[id], /admin/payments,
/superadmin/plans, /superadmin/coupons and /superadmin/payment-methods. Pro card features now
come from the plan. Part 2 is done too: boost credits (a ledger; plans grant
them each period and on trials, members buy packs, refunds take unspent ones back), boosted Asks
(one credit: for a week the ask reaches more members and is listed first in the public search
and in holders' requests), plan limits (Asks a month, saved card themes), renewal reminders
(before a paid plan or a trial ends; nothing renews automatically), NFC, metal and embossed card
orders paid through checkout with GST (the cards module registers them as a payable item), and
/superadmin/revenue (revenue by item and payment method, GST, refunds, monthly chart, active
paid plans, MRR, new and churned plans, CSV export). Part 3 is done: an `ads` module, off until a
Super Admin enables it, with advertisers, placements (dashboard, public Ask search, Browse), ads
targeted by audience, city, business category and group, schedules, weights, a daily per-viewer
cap, flat, CPM or CPC pricing, signed click links with bot and repeat-click filtering, counts
buffered in Redis and written every minute, /admin/ads (ads, advertisers, placements,
performance with daily chart and revenue) and an Ads section on /superadmin/revenue. Plugins can
now add payment providers (`paymentProviders` in the plugin SDK): they are offered at checkout
only while the plugin is on, can send the buyer to their own payment page, and receive signed
notifications at /v1/public/payments/providers/:key/callback.

| Phase                           | Scope                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Foundation (done)            | Monorepo, Docker, CI. Core: users, profiles, roles, permissions, settings, module registry, event outbox, notification channels, templates, audit log, UI slots. Auth: email OTP, access and refresh tokens, sessions. Admin: users, roles, modules, settings, templates, audit, event deliveries. Plugin SDK, plugin host and the hello-world example plugin. `packages/shared`. MinIO (S3) in Docker. Master data tables: companies with aliases (pg_trgm fuzzy search), industries, departments, seniority levels, cities, business groups, group cities and chapters, memberships, user companies; seeded reference data. |
| 2. Profiles and master data     | Full profile (photo, designation, city, bio, languages, optional phone), own company, social links with visibility, contact methods, files on S3/MinIO. Master data management: merge duplicate companies, edit aliases, departments, seniority levels, industries and cities (tables exist since Phase 1). Notification and privacy settings. DPDP: consent records, data export, delete my data.                                                                                                                                                                                                                            |
| 3. Network                      | Connections (Gives) with field-level encrypted contact name and phone that no API returns, Asks, give-to-get rule, matching worker and scoring, match notifications, double opt-in introductions, chat, outcomes, Magic Ask box with guest query hand-off and optional AI parsing behind a flag, public Ask search.                                                                                                                                                                                                                                                                                                           |
| 4. Points and testimonials      | Points ledger, configurable values, anti-cheat (both sides confirm, per-pair monthly cap, admin reversal), levels and badges, leaderboards (overall, monthly, city, group, opt-out), testimonials with holder approval, spam reports.                                                                                                                                                                                                                                                                                                                                                                                         |
| 5. Business groups              | Groups, cities, chapters; membership requests and invites with admin approval; verified badges; directories, announcements, Asks feed, leaderboard and chat per level; search filters.                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| 6. Digital card and themes      | Card at /u/username, 20 JSON themes (6 general, 6 3D, 8 industry) with import and My Theme, vCard, QR, share, lead form, appointment slots, UPI QR, gallery, catalog, video, Wallet passes, Three.js 3D card, card analytics events.                                                                                                                                                                                                                                                                                                                                                                                          |
| 7. Payments and plans           | Payment provider registry: Free, Coupon, Manual (bank, UPI, cash, cheque with admin approval), optional Razorpay. Plans, subscriptions, credits, invoices, boosted Asks, NFC and 3D card orders with tracking and bulk orders.                                                                                                                                                                                                                                                                                                                                                                                                |
| 8. Analytics                    | Append-only analytics events, roll-up jobs, personal dashboard graphs, admin platform and group dashboards.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| 9. Integrations                 | Webhooks (HMAC-SHA256, retries, delivery log), scoped hashed API keys, public REST API, OAuth connectors with field mapping (HubSpot, Zoho, Salesforce, Pipedrive, LeadSquared, Google Calendar, Calendly), WhatsApp channel.                                                                                                                                                                                                                                                                                                                                                                                                 |
| 10. Ads, plugins and operations | Ads behind a flag (advertisers, placements, targeting, impressions, clicks), plugin install and uninstall with reversible migrations, support tickets, announcements, FAQ, legal pages, backups and data export, production hardening.                                                                                                                                                                                                                                                                                                                                                                                        |
