<!-- context-status: active -->
<!-- last-updated: 2026-12-28 -->

# sub5tr4cker — Project Context

Open-source Next.js app for managing shared subscriptions. Admin pays for a service, splits cost with members, automates reminders and payment tracking.

## Quick Facts

- **Stack**: Next.js 16 (App Router), MongoDB/Mongoose **or SQLite (local mode)**, **n450s_auth (advanced mode, OAuth2/OIDC)** / token cookie (local mode), Resend, grammy, node-cron, persisted notification task queue (ScheduledTask)
- **UI**: Tailwind CSS + shadcn/ui with a sidebar dashboard shell, richer cards, tabs, and settings surfaces
- **Origin**: Migrated from a Google Sheets + Apps Script setup (see `docs/legacy/`)
- **Phase**: Core MVP plus dashboard refresh (including an admin "subscriptions you pay for" table), editable groups with soft-delete from the UI, DB-backed app settings (Mongo via `MongooseAdapter` in advanced mode; `config.json` in local mode), a dedicated **notifications hub** for workspace email + Telegram setup, **scheduled tasks** page for admins to cancel/retry queued reminders, per-group email accent + style presets with live preview, shared themed email templates, aggregated reminders by user (optional), profile email/Telegram toggles, optional per-group **save email params** for Activity sent-email preview, and **Telegram-only member support** where member email is optional. **Local-first mode** via `s54r` CLI (SQLite, no MongoDB, auto-login, Telegram polling, OS-native cron, export/import/migrate), with local auth now avoiding eager MongoDB adapter startup and Telegram invite links working for SQLite-backed member ids. **API routes, cron jobs, Activity, member portal, and grammy handlers** use the shared `StorageAdapter` (`db()`) so local and advanced modes share one code path.

## Key Directories

- `src/app/` — pages + API routes (auth, dashboard, groups, billing, telegram, cron)
- `src/app/(auth)/` — login, register
- `src/app/(legal)/` — public legal pages (`/privacy`, `/cookies`, `/terms`) reading operator-editable `legal.*` settings via `src/lib/legal/config.ts` (persist to Mongo in advanced mode, to `config.json` in local mode since 0.40.1; `LEGAL_*` env vars as read fallback)
- `src/app/(dashboard)/` — dashboard home, group detail/edit/new, notifications hub, scheduled tasks (queue), activity, settings (incl. **Legal & privacy** tab)
- `src/app/api/` — groups CRUD, group notification toggles, billing, notifications, scheduled tasks (queue admin), settings, confirm, telegram webhook/link, cron, register
- `src/lib/` — db, auth, settings service, tokens (confirmation + link), email, telegram, billing calculator, notifications, tasks (queue + worker)
- `src/lib/storage/` — `StorageAdapter` interface, `MongooseAdapter`, `SqliteAdapter`, domain types, adapter factory
- `src/lib/config/` — `ConfigManager` (reads/writes `~/.sub5tr4cker/config.json`), local-mode setting helpers
- `src/lib/auth/local.ts` — local-mode auth token generation and cookie validation
- `src/models/` — Mongoose schemas (User, Group, BillingPeriod, PriceHistory, Notification, Settings, ScheduledTask, AuditEvent)
- `src/jobs/` — check-billing-periods, enqueue-reminders, enqueue-follow-ups, reconcile-overdue, send-follow-ups, run-notification-tasks, runner
- `src/cli/` — Commander CLI (`s54r` / `substrack`), local commands (init, start, notify, export, import, migrate, cron-install, uninstall)
- `src/components/features/groups/` — GroupCard, group form, delete-group flow, and group UI
- `docs/` — architecture plan, data models, API design

## Core Flow

1. Admin creates group → adds members → sets billing config
2. Cron creates billing periods monthly when the collection window opens (renewal day, or earlier if the group uses payment in advance), or manual for variable mode
3. Reminders sent via email/Telegram with payment link
4. Member verifies payment via member-portal deep link (`?pay=...&open=confirm`), `POST .../self-confirm`, or Telegram → `admin_confirmation_request` notifies the admin (Telegram when linked and Telegram notifications are on; otherwise email if allowed)
5. Admin confirms in dashboard or via Telegram → status confirmed

**Reminder paths:** Cron enqueues `ScheduledTask` rows (`payment_reminder`, `aggregated_payment_reminder`, `admin_confirmation_request` only). Manual dashboard **Notify unpaid** sends aggregated reminders **without** the queue (see `docs/api-design.md` Flows).

## Operating Modes

| Mode | Storage | Auth | Telegram | Setup |
|------|---------|------|----------|-------|
| **local** | SQLite (`~/.sub5tr4cker/data.db`) | Token cookie (auto-login) | Polling | `s54r init` |
| **advanced** | MongoDB | **n450s_auth (OAuth2/OIDC) — sliding 7-day refresh tokens via middleware** (+ email/password fallback) | Webhook | `s54r setup` or env vars |

Switch: `SUB5TR4CKER_MODE=local` (set by `s54r start`).

## Implemented APIs (see docs/api-design.md)

- Groups: GET/POST /api/groups, GET/PATCH/DELETE /api/groups/[groupId]
- Group notifications: PATCH /api/groups/[groupId]/notifications (includes `saveEmailParams`)
- Activity: GET /api/activity, GET /api/activity/notifications/[notificationId]/email (rebuild from stored template params)
- Members: POST/PATCH/DELETE /api/groups/[groupId]/members(/[memberId])
- Billing: GET/POST /api/groups/[groupId]/billing, PATCH period, confirm, self-confirm
- Notifications: GET /api/notifications (templates list/preview APIs exist but are deprecated for first-party UI — use `docs/api-design.md`)
- Group preview: GET /api/groups/[groupId]/notification-preview (deprecated for first-party UI)
- Settings: GET/PATCH /api/settings, POST /api/settings/test-email, POST /api/settings/test-telegram
- Auth: GET /api/auth/n450s/login, GET /api/auth/n450s/callback, GET /api/auth/n450s/logout (advanced mode, primary). NextAuth was re-mounted after the 0.39.0 migration as an email/password fallback (`credentials` provider + `/api/register`), plus a `magic-invite` provider for Telegram invite magic-login links (restored in 0.40.1). OAuth callback stores tokens in HttpOnly cookies (`s5_at`/`s5_rt`) and links `User.authIdentityId` to the **verified access token `sub`** (same claim `auth()` uses), not a divergent `/oauth/userinfo` `sub`. Logout clears the real session cookies incl. the NextAuth fallback (fixed 0.40.1). Post-login redirects use `general.appUrl` / `APP_URL` then `X-Forwarded-*`, not raw container `Host`. Local mode unchanged: token cookie set by `s54r start`, no auth API.
- Telegram: POST /api/telegram/webhook, POST /api/telegram/link, GET /api/groups/[groupId]/members/[memberId]/telegram-invite (admin copyable member deep link); bot `/services`, `/help`, rich invite welcome; new invite users persist `telegram.chatId`
- Dashboard: GET/POST /api/dashboard/balances and PUT /api/dashboard/trust-members (the "Who paid" card), GET /api/dashboard/quick-status (aligned `unpaidCount` rules with GET /api/groups; `groupsNeedingAttention` / `groupsEligibleForReminders`), GET/POST /api/dashboard/notify-unpaid (POST accepts optional groupIds, paymentIds, channelPreference; groups by linked user/email/member fallback so Telegram-only members can still receive one combined reminder; cron aggregation uses the notifications.aggregateReminders setting)
- Scheduled tasks (admin): GET /api/scheduled-tasks, PATCH /api/scheduled-tasks/[taskId], POST /api/scheduled-tasks/bulk-cancel
- Cron: POST /api/cron/billing, reminders, follow-ups, notification-tasks (x-cron-secret; fail closed when `security.cronSecret` unset — 0.40.1). Reminder cadence honors the linked user's `reminderFrequency` (`once` / `every_3_days` / `daily`) via idempotency-key buckets since 0.40.1; unlinked members stay daily.
- Confirm: GET /api/confirm/[token] (email "I paid")

## Context Files

- `_context/architecture.md` — system design details
- `_context/stack.md` — dependencies and versions
- `_context/conventions.md` — code patterns
- `_context/integrations.md` — external service details
