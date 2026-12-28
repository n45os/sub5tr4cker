import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { applyAdminPaymentDecision } from "@/lib/billing/admin-confirm";
import { buildBalances, listTrustedClaims } from "@/lib/dashboard/balances";
import { getOpenOutstandingPeriods } from "@/lib/dashboard/billing-snapshot";
import { db, isStorageId } from "@/lib/storage";

const storageId = z.string().refine(isStorageId, "Invalid id");

const settleSchema = z.object({
  // undo puts the payments back to unpaid
  action: z.enum(["paid", "undo"]),
  payments: z
    .array(
      z.object({ groupId: storageId, periodId: storageId, memberId: storageId })
    )
    .min(1)
    .max(200),
});

function unauthorized() {
  return NextResponse.json(
    { error: { code: "UNAUTHORIZED", message: "Not authenticated" } },
    { status: 401 }
  );
}

// who owes what, one entry per person across the groups this user runs
export async function GET() {
  const session = await auth();
  if (!session?.user?.id) return unauthorized();

  const store = await db();
  const adminId = session.user.id;
  const groups = (await store.listGroupsForUser(adminId, "")).filter(
    (group) => group.adminId === adminId && group.isActive
  );
  const now = new Date();
  const periods =
    groups.length === 0
      ? []
      : await getOpenOutstandingPeriods(
          store,
          groups.map((group) => group.id),
          now
        );
  const allPeriods = (
    await Promise.all(groups.map((group) => store.getPeriodsForGroup(group.id)))
  ).flat();

  return NextResponse.json({
    data: {
      ...buildBalances(groups, periods),
      trustedClaims: listTrustedClaims(groups, allPeriods, now),
      groupCount: groups.length,
      trustMembers:
        groups.length > 0 &&
        groups.every((group) => group.billing.trustMembers === true),
    },
  });
}

// mark a list of payments paid (or undo that) in one go
export async function POST(request: NextRequest) {
  const session = await auth();
  if (!session?.user?.id) return unauthorized();

  const parsed = settleSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: {
          code: "VALIDATION_ERROR",
          message: "Invalid request body",
          details: parsed.error.flatten(),
        },
      },
      { status: 400 }
    );
  }

  const actor = {
    id: session.user.id,
    name: session.user.name || session.user.email || "Unknown",
  };
  let updated = 0;
  // one after the other: two payments may sit in the same period document
  for (const payment of parsed.data.payments) {
    const result = await applyAdminPaymentDecision({
      ...payment,
      action: parsed.data.action === "paid" ? "confirm" : "reject",
      actor,
    });
    if (!result.ok) {
      const forbidden = result.code === "FORBIDDEN";
      return NextResponse.json(
        {
          error: {
            code: forbidden ? "FORBIDDEN" : "NOT_FOUND",
            message: forbidden
              ? "Only the admin can change payments"
              : "Payment not found",
            details: { updated },
          },
        },
        { status: forbidden ? 403 : 404 }
      );
    }
    updated += 1;
  }

  return NextResponse.json({ data: { updated } });
}
