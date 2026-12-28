import { describe, expect, it } from "vitest";
import type {
  StorageBillingPeriod,
  StorageGroupMember,
  StorageMemberPayment,
} from "@/lib/storage";
import { buildBalances, listTrustedClaims } from "./balances";

function member(id: string, nickname: string, over: Partial<StorageGroupMember> = {}) {
  return {
    id,
    nickname,
    userId: null,
    email: null,
    isActive: true,
    leftAt: null,
    ...over,
  } as StorageGroupMember;
}

function payment(
  memberId: string,
  status: StorageMemberPayment["status"],
  over: Partial<StorageMemberPayment> = {}
) {
  return {
    memberId,
    memberNickname: memberId,
    memberEmail: null,
    amount: 3.33,
    adjustedAmount: null,
    status,
    memberConfirmedAt: null,
    adminConfirmedAt: null,
    ...over,
  } as StorageMemberPayment;
}

function period(id: string, groupId: string, start: string, payments: StorageMemberPayment[]) {
  return {
    id,
    groupId,
    periodLabel: id,
    periodStart: new Date(start),
    currency: "EUR",
    payments,
  } as StorageBillingPeriod;
}

const youtube = {
  id: "g1",
  name: "YouTube",
  members: [
    member("y-tur", "tur", { userId: "u1", email: "Tur@example.com" }),
    member("y-niki", "niki", { userId: "u2" }),
  ],
};
const apple = {
  id: "g2",
  name: "Apple",
  members: [
    member("a-tur", "tur", { email: "tur@example.com" }),
    member("a-gone", "gone", { isActive: false }),
  ],
};

describe("buildBalances", () => {
  it("joins one person across groups when only one group has the account link", () => {
    const { owing, settled } = buildBalances(
      [apple, youtube],
      [
        period("dec", "g1", "2026-12-02", [
          payment("y-tur", "overdue"),
          payment("y-niki", "confirmed"),
        ]),
        period("nov", "g1", "2026-11-02", [payment("y-tur", "pending")]),
        period("apple-dec", "g2", "2026-12-22", [
          payment("a-tur", "member_confirmed", { amount: 5.5 }),
        ]),
      ]
    );
    expect(owing).toHaveLength(1);
    expect(owing[0].totals).toEqual([{ currency: "EUR", amount: 12.16 }]);
    expect(owing[0].items.map((i) => i.periodId)).toEqual(["nov", "dec", "apple-dec"]);
    expect(owing[0].items.map((i) => i.saysPaid)).toEqual([false, false, true]);
    expect(settled.map((p) => p.name)).toEqual(["niki"]);
  });

  it("uses the adjusted amount and keeps people who left but still owe", () => {
    const { owing } = buildBalances(
      [apple],
      [
        period("p", "g2", "2026-12-22", [
          payment("a-gone", "overdue", { adjustedAmount: 2 }),
          payment("a-tur", "waived"),
        ]),
      ]
    );
    expect(owing.map((p) => [p.name, p.totals[0].amount])).toEqual([["gone", 2]]);
  });
});

describe("listTrustedClaims", () => {
  it("lists recent payments no admin has checked", () => {
    const at = (day: string) => new Date(day);
    const claims = listTrustedClaims(
      [youtube],
      [
        period("dec", "g1", "2026-12-02", [
          payment("y-tur", "confirmed", { memberConfirmedAt: at("2026-12-20") }),
          payment("y-niki", "confirmed", {
            memberConfirmedAt: at("2026-12-20"),
            adminConfirmedAt: at("2026-12-21"),
          }),
        ]),
        period("sep", "g1", "2026-09-02", [
          payment("y-tur", "confirmed", { memberConfirmedAt: at("2026-09-05") }),
        ]),
      ],
      at("2026-12-28")
    );
    expect(claims.map((c) => [c.name, c.periodId])).toEqual([["y-tur", "dec"]]);
  });
});
