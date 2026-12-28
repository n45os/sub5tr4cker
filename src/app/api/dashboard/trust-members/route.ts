import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { logAudit } from "@/lib/audit";
import { auth } from "@/lib/auth";
import { db } from "@/lib/storage";

const trustSchema = z.object({ enabled: z.boolean() });

// switch "I paid counts as paid" for every active group this user runs
export async function PUT(request: NextRequest) {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json(
      { error: { code: "UNAUTHORIZED", message: "Not authenticated" } },
      { status: 401 }
    );
  }

  const parsed = trustSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: { code: "VALIDATION_ERROR", message: "Invalid request body" } },
      { status: 400 }
    );
  }

  const { enabled } = parsed.data;
  const store = await db();
  const adminId = session.user.id;
  const groups = (await store.listGroupsForUser(adminId, "")).filter(
    (group) => group.adminId === adminId && group.isActive
  );
  for (const group of groups) {
    if ((group.billing.trustMembers === true) === enabled) continue;
    await store.updateGroup(group.id, {
      billing: { ...group.billing, trustMembers: enabled },
    });
    await logAudit({
      actorId: adminId,
      actorName: session.user.name || session.user.email || "Unknown",
      action: "group_edited",
      groupId: group.id,
      metadata: { trustMembers: enabled },
    });
  }

  return NextResponse.json({ data: { trustMembers: enabled } });
}
