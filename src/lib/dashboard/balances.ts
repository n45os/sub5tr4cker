import type {
  StorageBillingPeriod,
  StorageGroup,
  StorageMemberPayment,
} from "@/lib/storage";
import { normalizeMemberEmailForAggregation } from "@/lib/notifications/member-email";

export interface BalanceItem {
  groupId: string;
  groupName: string;
  periodId: string;
  periodLabel: string;
  periodStart: string;
  memberId: string;
  amount: number;
  currency: string;
  /** the member says they paid and the admin has not confirmed it yet */
  saysPaid: boolean;
}

export interface PersonBalance {
  key: string;
  name: string;
  totals: Array<{ currency: string; amount: number }>;
  items: BalanceItem[];
}

export interface Balances {
  owing: PersonBalance[];
  settled: Array<{ key: string; name: string }>;
}

const CLAIM_WINDOW_DAYS = 30;

/** payments settled on the member's word alone in the last 30 days, newest first */
export function listTrustedClaims(
  groups: BalanceGroup[],
  periods: StorageBillingPeriod[],
  now: Date
): Array<BalanceItem & { name: string; claimedAt: string }> {
  const since = now.getTime() - CLAIM_WINDOW_DAYS * 24 * 60 * 60 * 1000;
  const groupById = new Map(groups.map((group) => [group.id, group]));
  const claims: Array<BalanceItem & { name: string; claimedAt: string }> = [];
  for (const period of periods) {
    const group = groupById.get(period.groupId);
    if (!group) continue;
    for (const payment of period.payments) {
      if (payment.status !== "confirmed" || payment.adminConfirmedAt) continue;
      if (!payment.memberConfirmedAt) continue;
      if (payment.memberConfirmedAt.getTime() < since) continue;
      claims.push({
        ...toItem(group, period, payment),
        name: payment.memberNickname,
        claimedAt: payment.memberConfirmedAt.toISOString(),
      });
    }
  }
  return claims.sort((a, b) => b.claimedAt.localeCompare(a.claimedAt));
}

function toItem(
  group: BalanceGroup,
  period: StorageBillingPeriod,
  payment: StorageMemberPayment
): BalanceItem {
  return {
    groupId: group.id,
    groupName: group.name,
    periodId: period.id,
    periodLabel: period.periodLabel,
    periodStart: period.periodStart.toISOString(),
    memberId: payment.memberId,
    amount: payment.adjustedAmount ?? payment.amount,
    currency: period.currency,
    saysPaid: payment.status === "member_confirmed",
  };
}

type BalanceGroup = Pick<StorageGroup, "id" | "name" | "members">;

function isOutstanding(payment: StorageMemberPayment): boolean {
  return (
    payment.status === "pending" ||
    payment.status === "overdue" ||
    payment.status === "member_confirmed"
  );
}

function sumByCurrency(items: BalanceItem[]) {
  const cents = new Map<string, number>();
  for (const item of items) {
    cents.set(
      item.currency,
      (cents.get(item.currency) ?? 0) + Math.round(item.amount * 100)
    );
  }
  return [...cents].map(([currency, value]) => ({
    currency,
    amount: value / 100,
  }));
}

/**
 * one balance per person across all groups. periods must already be limited to
 * those open for collection. rows of the same person are joined by account
 * first and by email second, since one group may lack the account link
 */
export function buildBalances(
  groups: BalanceGroup[],
  openPeriods: StorageBillingPeriod[]
): Balances {
  const userIdByEmail = new Map<string, string>();
  for (const group of groups) {
    for (const member of group.members) {
      const email = normalizeMemberEmailForAggregation(member.email);
      if (email && member.userId) userIdByEmail.set(email, member.userId);
    }
  }

  const keyFor = (
    memberId: string,
    userId: string | null | undefined,
    rawEmail: string | null | undefined
  ) => {
    const email = normalizeMemberEmailForAggregation(rawEmail);
    const account = userId ?? userIdByEmail.get(email);
    if (account) return `user:${account}`;
    return email ? `email:${email}` : `member:${memberId}`;
  };

  const people = new Map<string, { name: string; items: BalanceItem[] }>();
  const personFor = (key: string, name: string) => {
    const existing = people.get(key);
    if (existing) return existing;
    const created = { name, items: [] as BalanceItem[] };
    people.set(key, created);
    return created;
  };

  const groupById = new Map(groups.map((group) => [group.id, group]));
  for (const group of groups) {
    for (const member of group.members) {
      if (!member.isActive || member.leftAt) continue;
      personFor(keyFor(member.id, member.userId, member.email), member.nickname);
    }
  }

  for (const period of openPeriods) {
    const group = groupById.get(period.groupId);
    if (!group) continue;
    for (const payment of period.payments) {
      if (!isOutstanding(payment)) continue;
      const member = group.members.find((m) => m.id === payment.memberId);
      const key = keyFor(
        payment.memberId,
        member?.userId,
        member?.email ?? payment.memberEmail
      );
      personFor(key, member?.nickname ?? payment.memberNickname).items.push(
        toItem(group, period, payment)
      );
    }
  }

  const owing: PersonBalance[] = [];
  const settled: Balances["settled"] = [];
  for (const [key, { name, items }] of people) {
    if (items.length === 0) {
      settled.push({ key, name });
      continue;
    }
    items.sort((a, b) => a.periodStart.localeCompare(b.periodStart));
    owing.push({ key, name, items, totals: sumByCurrency(items) });
  }

  const total = (person: PersonBalance) =>
    person.totals.reduce((sum, t) => sum + t.amount, 0);
  owing.sort((a, b) => total(b) - total(a) || a.name.localeCompare(b.name));
  settled.sort((a, b) => a.name.localeCompare(b.name));
  return { owing, settled };
}
