Phase 1: Foundation and email OTP login
Phase 1. Create the monorepo (apps/web, apps/api, packages/shared, packages/plugin-sdk), build every feature as an independent module with a manifest, build the module registry, event bus, UI extension slots and the Super Admin module manager (enable or disable modules), include an example hello-world plugin that adds a menu item and a dashboard widget, docker-compose with Postgres, Redis and MinIO, environment handling, Prisma schema and migrations for identity and access (users, profiles, roles, permissions, role_permissions, user_roles, sessions, otp_codes, audit_logs, settings) and master data (companies, company_aliases, industries, departments, seniority_levels, cities, business_groups, group_cities, group_chapters, memberships, user_companies). Implement email OTP register and login (no mobile OTP), JWT plus rotating refresh cookie, permission guard, audit logging, a seed script that creates the first Super Admin from env variables, and tests.

Phase 2: Network core
Phase 2. Add connections (with field-level encrypted contact data that no API returns), asks, matches, introductions, messages and notifications. Build the BullMQ matching worker with pg_trgm alias matching and scoring, the give-to-get rule, expiry jobs, and REST endpoints with validation. Add the public Magic Ask box API (counts only, guest query saved and attached after login). Include tests for matching accuracy and privacy leaks.

Phase 3: Frontend for users
Phase 3. Build the Next.js frontend: public home with Magic Ask box, Top 10 leaderboard, public Ask search, email OTP login and register, user dashboard (analytics graphs are added in Phase 7), My Connections, Post Ask, My Asks, Matches and Requests, Chat, Profile with social links and group badges, Privacy and data pages. Mobile-first, accessible, clean professional design, loading and error states.

Phase 4: Points, testimonials, groups
Phase 4. Implement points_ledger with configurable rules and anti-cheat, levels and badges, leaderboards, testimonials with holder approval, business groups, cities and chapters with verified badges, group spaces (directory, announcements, feed, leaderboard) and search filters. Add the related UI.

Phase 5: Admin and Super Admin panels
Phase 5. Build /admin and /superadmin: user verification and blocking, moderation queues, reports, master data management with company merge and aliases, groups and chapters, announcements, support tickets, points adjustments, admin management with permissions, module and plugin manager, plans and pricing, coupons (create, limits, usage reports), payment methods on or off, manual payment approval queue, matching and points rules, settings, audit log viewer, analytics. Admins must never see Give contact details.

Phase 6: Digital card, NFC and 3D
Phase 6. Build the digital card module with a full THEME ENGINE.

A. DATA
Tables: cards, card_templates (themes), user_themes (a user's saved custom copy of a theme), card_views, card_leads, appointments, card_orders, nfc_cards, card_addons. Public card page at /u/username with all mandatory features: photo, logo, name, designation, company, tagline, about; one-tap Call, WhatsApp, Email, SMS, Directions; vCard download; social links; services, products, gallery, catalog PDF, video; UPI QR; group badges, level, testimonials; lead form; appointment booking; QR share; Wallet pass; analytics.

B. THEME ENGINE (core requirement)
Every theme is a JSON file validated by a schema (zod), versioned, and rendered by ONE card renderer. No theme has its own hard-coded page. A theme JSON has these parts:

1. meta: id, name, category (general, 3d, service), tags, preview image, free or premium, version, author.
2. tokens: colour palette (primary, secondary, accent, background, surface, text, muted), gradients, fonts (heading, body, from Google Fonts), font sizes, border radius, shadows, spacing, button style (filled, outline, pill, glass, 3D).
3. layout: section order and visibility (header, about, contact buttons, services, products, gallery, video, testimonials, badges, social links, lead form, appointment, QR), and layout type (stacked, split, bento grid, tabs, story style, link-list).
4. header: cover image or video, logo position, avatar shape (circle, square, hex), banner height, overlay.
5. background: solid, gradient, image, pattern, animated gradient, video, particles.
6. effects: 3D tilt, parallax, glassmorphism, flip, rotate, floating depth, hover and scroll animations, with intensity settings.
7. components: variants for service cards, gallery (grid, carousel, masonry), testimonials (slider, list), icons (line, filled, duotone).
8. 3D block (for 3d themes): Three.js scene config (card model, material such as paper, plastic, metal, embossed gold, lighting, rotation speed, logo extrusion).
9. custom: optional custom CSS (Pro plan only, sanitised, scoped to the card).

C. 20 LAUNCH THEMES (seed all of them, each with a preview image and demo data)
General (6): 1 Classic, 2 Minimal White, 3 Corporate Blue, 4 Executive Dark, 5 Modern Gradient (bento layout), 6 Glassmorphism.
3D (6): 7 3D Flip Card (tap to flip front and back), 8 3D Tilt Parallax (follows finger or mouse), 9 3D Rotating Cube (each face is a section), 10 3D Floating Layers (depth cards), 11 3D Metal Embossed (metal or gold card look), 12 3D Logo Showcase (extruded rotating logo).
Service and industry (8): 13 CA and Finance, 14 Doctor and Clinic, 15 Real Estate (property gallery focus), 16 Manufacturer and Industrial (catalog and products focus), 17 Lawyer and Legal, 18 IT and Software (dark tech style), 19 Restaurant and Cafe (menu focus), 20 Photographer and Creative (portfolio focus).
Also include a small festival pack (Diwali, New Year, Independence Day) as optional extra themes, and make layouts similar to what other digital visiting card companies offer (profile with cover, link-list, story style, bento grid) available inside these themes.
Each 3D theme must have an automatic non-3D fallback for low-end devices and for users with reduced-motion settings, and must load fast (lazy load Three.js, target under 2 seconds on a mid-range phone).

D. USER THEME EDITOR (highly editable)
Live split-screen editor with mobile and desktop preview. A user can: switch theme in one tap without losing content; change every colour with a picker and ready palettes; change heading and body fonts; change font sizes, button style, corner radius, shadows; upload cover, background image or video and logo; reorder, show or hide sections with drag and drop; choose layout type and avatar shape; set 3D settings (card material, rotation speed, logo extrusion) on 3D themes; set background effect and animation intensity; add custom CSS (Pro only); undo and redo; reset to theme default; duplicate a theme; save as My Theme; preview before publish; autosave drafts. Free users get basic themes and limited edits; Pro unlocks all themes and full editing.

E. ADMIN THEME BUILDER
Admin can create a theme from scratch or by duplicating one, edit the JSON visually, import and export theme JSON, validate it, version it, set category, tags, free or premium, publish, unpublish, feature a theme, and see usage count per theme. Adding a new theme needs no code deployment.

F. NFC, ORDERS AND 3D PHYSICAL
NFC order flow with admin order tracking (design, logo upload, pay, track), NFC cards linked to a card with profile swap, bulk orders for chapters and companies. Physical embossed or metal 3D cards as an add-on.

G. ANALYTICS AND GATING
Card views, taps, saves, leads per card, and theme usage report. Gate premium themes and editing features through plans. Write tests for theme validation, rendering of all 20 themes, theme switching without data loss, and fallback for 3D.

Phase 7: Analytics dashboards
Phase 7. Build analytics graphics and data on the dashboards of every user, admin and super admin.

A. EVENT TRACKING
Create analytics_events (id, owner_user_id, event_type, entity_type, entity_id, source, device, city, anonymous_visitor_hash, meta, occurred_at), append-only, indexed by owner and date. Track: card_view, call_tap, whatsapp_tap, sms_tap, email_tap, directions_tap, save_contact, social_link_click, qr_scan, nfc_tap, card_share, lead_submitted (inquiry), appointment_booked, message_sent, message_received, ask_posted, match_received, intro_requested, intro_accepted, intro_declined, referral_given, referral_received, business_closed (with value), testimonial_received, points_earned, level_changed. Filter bots, count unique visitors using a hashed anonymous id (no raw IP stored), and respect cookie consent.
Roll events up with BullMQ jobs into daily_stats (owner_user_id, date, metric, value, dimension) so dashboards load fast. Cache dashboard queries in Redis.

B. USER DASHBOARD (graphs, charts and data, mobile-first)

1. Top KPI cards with change versus the previous period: card views, contact actions, inquiries, appointments, referrals, points.
2. Card performance: line chart of views over time (7, 30, 90 days and custom range), bar chart of contact actions (call, WhatsApp, SMS, email, directions, save contact), donut chart of traffic source (NFC, QR, link, WhatsApp share, search), device split, top cities, and a funnel (views, contact actions, inquiries, appointments).
3. Inquiries and communication: table of inquiries with status (new, contacted, closed), search, filter and CSV export; call and message counts; appointments list; chat messages sent and received; average response time.
4. Referrals: given versus received per month, introduction funnel (matched, accepted, closed), business closed and total value, success rate, top partners (names shown only with consent).
5. Testimonials: total, average rating, rating distribution chart, recent testimonials, pending approvals.
6. Points: total and monthly points, points history line chart, level progress bar to the next level, rank in city and in group, points by activity type (donut), and a how-to-earn-more panel.
7. Network: connections added, asks posted, match rate, profile completeness.
8. Smart insights: best day and time to share the card, suggested actions, and goals the user can set (for example 50 views a month).
   Controls: date range, compare with previous period, export CSV and PDF, and an optional weekly email report. Include empty states, loading skeletons and a refresh every 60 seconds. Use Recharts.

C. ADMIN AND SUPER ADMIN DASHBOARDS
Admin: user growth, active users (daily and monthly), asks, match rate, introduction success rate, moderation queue size, theme usage, NFC orders by status, city and group leaderboards, and group or chapter-wise reports with filters. Super Admin adds: revenue by plan, card, NFC and ads, subscriptions and churn, ads performance (impressions, clicks, click-through rate), and exportable reports. Admins only see aggregates and never see Give contact details.

D. PRIVACY AND PERFORMANCE
Owners see only their own analytics. Visitor identity is never exposed unless the visitor submitted a form. Provide an analytics opt-out on public cards if the owner wants it. Write tests for event tracking, rollup accuracy, permission checks, and dashboard query speed (target under 500 ms from cached rollups).

Phase 8: Payments (free, coupon, manual, optional Razorpay)
Phase 8. Build payments as a pluggable PaymentProvider interface (createOrder, confirm, refund, webhook) with a provider registry that Super Admin can switch on or off per provider. Implement four providers: (1) Free: free plans, free trial, and admin-granted plans. (2) Coupons: percent or flat, 100 percent coupons make the order free, expiry, total and per-user usage limits, applicable plans or products, minimum amount, and a usage report. (3) Manual payment: bank transfer, UPI QR, cash or cheque, with instructions set by Super Admin; the user submits a reference number and optional screenshot; the order stays pending until an Admin approves or rejects it with a reason; approval activates the plan and creates the invoice; every step is audited and the user is notified by email. (4) Razorpay: optional, enabled only when keys exist, with verified webhooks; if keys are missing, hide it and everything else must still work. The checkout page shows the available methods, a coupon box and the final price. Also build plans, subscriptions, payments, credits, invoices (PDF with GST fields), renewal reminders, boosted Asks, and plan limit enforcement. Payment providers must be addable later as plugins. Add the ads module (advertisers, ads, placements, targeting, impression and click tracking, frequency capping) behind a feature flag.

Phase 9: Integrations, API and plugin system
Phase 9. Implement event_outbox with retries, signed webhooks with delivery logs, API keys with scopes (hashed storage), a public REST API v1 with docs, and connectors for HubSpot, Zoho and Google Calendar (OAuth, encrypted tokens, field mapping UI). Build the full plugin system: manifest validation, install and uninstall flow with reversible migrations, permission approval screen, per-plugin settings page generated from the schema, event hooks, a plugin manager page for Super Admin, a developer guide and template, and two example plugins (a payment provider plugin and a notification channel plugin).

Phase 10: Testing and deployment
Phase 10. Review the whole codebase for bugs and list every issue found with its fix. Add end-to-end tests for the main flows (register, add give, post ask, match, introduce, pay), backup and restore scripts, health checks, a production docker-compose with Nginx and HTTPS, and a complete deployment guide.
