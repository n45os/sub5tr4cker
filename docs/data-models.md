# Data Models

## Entity Relationship Overview

```
User ──┬── owns ──── Group ──── has many ──── BillingPeriod
       │                │                         │
       │                ├── has many ── Member     ├── MemberPayment[]
       │                │              (embedded)  │   (embedded)
       │                └── has many ── PriceHistory
       │
       └── receives ── Notification
```

## User

The person using the platform. Can be an instance admin (first user or promoted), a group owner, or a member of groups.

```typescript
{
  _id: ObjectId,
  name: string,
  email: string,                          // unique, used for auth
  role: 'admin' | 'user',                 // instance-level: admin can access settings, activity, create groups; default 'user'
  emailVerified: Date | null,
  image: string | null,                   // avatar URL
  hashedPassword: string | null,          // null if using OAuth only
  authIdentityId: string | null,          // n450s identity sub linked at OAuth login (sparse unique)

  // notification channels
  telegram: {
    chatId: number | null,                // set when user links their Telegram
    username: string | null,
    linkedAt: Date | null,
  },
  telegramLinkCode: {                     // short-lived code for Telegram deep link account linking
    code: string,
    expiresAt: Date,
  } | null,
  notificationPreferences: {
    email: boolean,                       // default: true
    telegram: boolean,                    // default: false (until linked)
    reminderFrequency: 'once' | 'daily' | 'every_3_days',  // default: 'every_3_days'
  },
  welcomeEmailSentAt: Date | null,        // set when the one-time welcome/invite email has been sent

  createdAt: Date,
  updatedAt: Date,
}
```

**Indexes**: `email` (unique), `telegram.chatId` (sparse unique), `telegramLinkCode.code` (sparse unique), `authIdentityId` (sparse unique)

## Group

A subscription group managed by an admin.

```typescript
{
  _id: ObjectId,
  name: string,                           // e.g., "YouTube Premium Family"
  description: string | null,
  admin: ObjectId,                        // ref: User

  // subscription details
  service: {
    name: string,                         // e.g., "YouTube Premium"
    icon: string | null,                  // URL or emoji
    url: string | null,                   // service URL
    accentColor: string | null,           // hex e.g. #3b82f6; used in notification emails
    emailTheme: 'clean' | 'minimal' | 'bold' | 'rounded' | 'corporate', // notification template style preset
  },

  // billing configuration
  billing: {
    mode: 'equal_split' | 'fixed_amount' | 'variable',
    currentPrice: number,                 // current total price per period
    currency: string,                     // default: 'EUR'
    cycleDay: number,                     // day of month billing occurs (1-28)
    cycleType: 'monthly' | 'yearly',      // default: 'monthly'
    adminIncludedInSplit: boolean,         // does the admin pay a share too?
    fixedMemberAmount: number | null,     // only for 'fixed_amount' mode
    gracePeriodDays: number,              // days after collection opens before first automated reminder (default: 3)
    paymentInAdvanceDays: number,         // days before each renewal when the period opens (0 = on renewal day; default: 0)
    trustMembers: boolean,                # a member's "I paid" settles the payment without the admin (default: false)
  },

  // payment method
  payment: {
    platform: 'revolut' | 'paypal' | 'bank_transfer' | 'stripe' | 'custom',
    link: string | null,                  // e.g., "https://revolut.me/yourname"
    instructions: string | null,          // free text for bank transfer, etc.
    stripeAccountId: string | null,       // for Stripe integration (phase 2)
  },

  notifications: {
    remindersEnabled: boolean,            // default: true
    followUpsEnabled: boolean,            // default: true
    priceChangeEnabled: boolean,          // default: true
    saveEmailParams: boolean,             // default: false; when true, persist template args on Notification for activity email preview
  },

  // members (embedded for performance — groups rarely exceed 20 members)
  members: [{
    user: ObjectId | null,                // ref: User (null if email-only)
    email: string | null,                 // optional for Telegram-only members
    nickname: string,                     // display name in the group
    role: 'member' | 'admin',
    joinedAt: Date,
    leftAt: Date | null,                  // soft delete
    isActive: boolean,
    customAmount: number | null,          // override for this member (if not equal split)
    billingStartsAt: Date | null,         // first period member owes; null = from joinedAt
    acceptedAt: Date | null,              // when the member accepted their invite
    unsubscribedFromEmail: boolean,       // when true, skip reminder/invite/price-change emails for this member
  }],

  // communication
  announcements: {
    notifyOnPriceChange: boolean,         // default: true
    extraText: string | null,             // custom text appended to emails
  },

  // telegram group (optional)
  telegramGroup: {
    chatId: number | null,
    linkedAt: Date | null,
  },

  isActive: boolean,                      // soft delete
  inviteCode: string | null,              // for public invite links (null when revoked)
  inviteLinkEnabled: boolean,             // default: false; when false, join via link is blocked even if inviteCode is set
  initializedAt: Date | null,            // when the group was first initialized (billing bootstrapped)

  createdAt: Date,
  updatedAt: Date,
}
```

**Indexes**: `admin` (ref), `members.user` (ref), `members.email`, `inviteCode` (sparse unique)

**Invite link semantics:** The admin generates an invite code via POST `/api/groups/[groupId]/invite-link`, which sets `inviteCode` and `inviteLinkEnabled: true`. Users can join at `/invite/[code]` with email and nickname (no login). The admin can lock registration with PATCH (set `enabled: false`); the link stays valid but joins are rejected until re-enabled. DELETE clears `inviteCode` and sets `inviteLinkEnabled: false`, so the old link is invalid.

## BillingPeriod

One billing cycle for a group. Created automatically by the cron job or manually.

```typescript
{
  _id: ObjectId,
  group: ObjectId,                        // ref: Group
  periodStart: Date,                      // start of billing period (renewal anchor)
  collectionOpensAt: Date | undefined,    // when unpaid tracking applies; set at create from periodStart − group.paymentInAdvanceDays (legacy rows: treat as periodStart if missing)
  periodEnd: Date,                        // end of billing period
  periodLabel: string,                    // e.g., "Mar 2026"
  totalPrice: number,                     // total price for this period
  currency: string,
  priceNote: string | null,               // blanket admin note for the whole period (e.g. "annual price hike")

  // per-member payment tracking
  payments: [{
    memberId: ObjectId,                   // matches group.members._id
    memberEmail: string | null,           // denormalized when email exists
    memberNickname: string,               // denormalized
    amount: number,                       // this member's share
    adjustedAmount: number | null,        // admin override of the calculated share for this period+member
    adjustmentReason: string | null,      // free-text explanation for the adjustment
    status: 'pending' | 'member_confirmed' | 'confirmed' | 'overdue' | 'waived',
    memberConfirmedAt: Date | null,
    adminConfirmedAt: Date | null,
    confirmationToken: string | null,     // for email "I paid" links
    notes: string | null,                 // admin can add notes
  }],

  // reminder tracking
  reminders: [{
    sentAt: Date,
    channel: 'email' | 'telegram',
    recipientCount: number,
    type: 'initial' | 'follow_up',
  }],

  // metadata
  isFullyPaid: boolean,                   // computed: all payments confirmed
  createdAt: Date,
  updatedAt: Date,
}
```

**Indexes**: `group` + `periodStart` (compound unique), `payments.status`, `payments.confirmationToken` (sparse)

## PriceHistory

Tracks price changes for a group over time.

```typescript
{
  _id: ObjectId,
  group: ObjectId,                        // ref: Group
  price: number,                          // new price
  previousPrice: number | null,           // old price
  currency: string,
  effectiveFrom: Date,                    // when this price takes effect
  note: string | null,                    // admin explanation
  membersNotified: boolean,               // whether announcement was sent
  createdBy: ObjectId,                    // ref: User (admin)

  createdAt: Date,
}
```

**Indexes**: `group` + `effectiveFrom` (compound)

## Notification

Log of all notifications sent. Useful for debugging and user history.

```typescript
{
  _id: ObjectId,
  recipient: ObjectId | null,            // ref: User (null for email-only members)
  recipientEmail: string | null,
  recipientLabel: string,                // neutral display label for activity / delivery log
  group: ObjectId | null,                // ref: Group
  billingPeriod: ObjectId | null,        // ref: BillingPeriod

  type: 'payment_reminder'
      | 'payment_confirmed'
      | 'admin_confirmation_request'
      | 'price_change'
      | 'price_adjustment'
      | 'announcement'
      | 'invite'
      | 'follow_up'
      | 'member_message',

  channel: 'email' | 'telegram',
  status: 'sent' | 'failed' | 'pending',

  // content snapshot
  subject: string | null,                // for email
  preview: string,                       // short text preview
  emailParams: object | null,            // optional; serialized template args when group.notifications.saveEmailParams (rebuild sent email in Activity)

  // delivery metadata
  externalId: string | null,             // Resend message ID, Telegram message ID
  error: string | null,                  // if failed
  deliveredAt: Date | null,

  createdAt: Date,
}
```

**Indexes**: `recipient`, `group`, `type`, `createdAt` (TTL index optional — auto-delete after 90 days)

## ScheduledTask

Queue for notification delivery. Cron (or other producers) enqueue tasks; a worker claims and executes them via the notification service.

```typescript
{
  _id: ObjectId,
  type: 'payment_reminder' | 'aggregated_payment_reminder' | 'admin_confirmation_request',
  status: 'pending' | 'locked' | 'completed' | 'failed' | 'cancelled',
  runAt: Date,                            // when the task is due
  lockedAt: Date | null,                  // set when a worker claims the task
  lockedBy: string | null,               // worker identifier (e.g. hostname:pid)
  attempts: number,                       // number of execution attempts
  maxAttempts: number,                    // default 5
  lastError: string | null,               // last failure message
  completedAt: Date | null,               // set when status becomes completed
  cancelledAt: Date | null,               // set when status becomes cancelled (admin)
  idempotencyKey: string,                 // unique per business event and run window
  payload: {                              // type-specific payload
    groupId?: string,
    billingPeriodId?: string,
    memberId?: string,
    paymentId?: string,
    channel?: 'email' | 'telegram',
    memberEmail?: string | null,          // optional for aggregated_payment_reminder
    recipientKey?: string,                // aggregated reminder identity (user/email/member fallback)
    recipientLabel?: string,              // display label for admin task UIs
    payments?: Array<{ groupId, billingPeriodId, memberId, paymentId }>,  // for aggregated_payment_reminder
    [key: string]: unknown,
  },
  createdAt: Date,
  updatedAt: Date,
}
```

**Indexes**: `status` + `runAt` (for claiming), `lockedAt` (sparse, for stale lock recovery), `idempotencyKey` (unique), `type` + `payload.groupId`, `createdAt`

**Lifecycle**: pending → locked (worker claim) → completed or failed; failed tasks are retried with backoff until `maxAttempts`. Admins can set status to `cancelled` (no longer claimed). The worker skips sends when payment rows are no longer `pending`/`overdue` at execution time.

## Settings

Runtime configuration stored in MongoDB so app operators can manage integrations
from the dashboard instead of editing env files.

```typescript
{
  _id: ObjectId,
  key: string,                            // e.g. "email.apiKey"
  value: string | null,                   // encrypted for secret values when saved from the app
  category: 'general' | 'email' | 'telegram' | 'notifications' | 'security' | 'cron' | 'plugin' | 'legal',
  isSecret: boolean,
  label: string,
  description: string,
  createdAt: Date,
  updatedAt: Date,
}
```

**Indexes**: `key` (unique), `category`

## MemberRequest (planned — not yet implemented)

Requests from members to admins.

```typescript
{
  _id: ObjectId,
  group: ObjectId,                        // ref: Group
  fromUser: ObjectId,                     // ref: User
  type: 'add_member' | 'remove_self' | 'change_info' | 'other',
  message: string,
  status: 'pending' | 'approved' | 'rejected',
  adminResponse: string | null,
  resolvedAt: Date | null,

  createdAt: Date,
}
```

## AuditEvent

Audit trail for group operations, admin actions, and notification events.

```typescript
{
  _id: ObjectId,
  actor: ObjectId,                        // ref: User — who performed the action
  actorName: string,                      // denormalized display name
  action: 'payment_confirmed'
        | 'payment_self_confirmed'
        | 'payment_rejected'
        | 'payment_waived'
        | 'group_created'
        | 'group_edited'
        | 'member_added'
        | 'member_removed'
        | 'member_updated'
        | 'billing_period_created'
        | 'period_dedup_hit'
        | 'period_duplicate_merged',
  group: ObjectId | null,                 // ref: Group
  billingPeriod: ObjectId | null,         // ref: BillingPeriod
  targetMember: ObjectId | null,          // ref: Group.members
  metadata: Record<string, unknown>,      // action-specific details

  createdAt: Date,
}
```

**Indexes**: `actor`, `group`, `action`, `createdAt` (descending)

## Confirmation Token Structure

Tokens embedded in email "I paid" links use HMAC-SHA256:

```
payload = {
  memberId: string,
  periodId: string,
  groupId: string,
  exp: number          // expiry timestamp (7 days from creation)
}

token = base64url(JSON.stringify(payload)) + "." + hmac_sha256(payload, SECRET)
```

The token is validated by recomputing the HMAC and checking expiry. No database lookup needed for validation — only for the actual confirmation action.
