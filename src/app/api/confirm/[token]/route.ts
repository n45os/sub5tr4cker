import { NextRequest, NextResponse } from "next/server";
import {
  verifyConfirmationToken,
  createMemberPortalToken,
  getMemberPortalUrl,
} from "@/lib/tokens";
import { getSetting } from "@/lib/settings/service";

// GET never changes payment state: email scanners prefetch links, so the
// member confirms inside the portal where the confirm dialog opens
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ token: string }> }
) {
  const { token } = await params;
  const payload = await verifyConfirmationToken(token);
  const appUrl =
    (await getSetting("general.appUrl")) || new URL(request.url).origin;

  if (!payload) {
    return NextResponse.redirect(new URL("/link-expired", appUrl));
  }

  const memberPortalToken = await createMemberPortalToken(
    payload.memberId,
    payload.groupId
  );
  const memberPortalUrl = await getMemberPortalUrl(memberPortalToken);

  const target = new URL(memberPortalUrl, appUrl);
  target.searchParams.set("pay", payload.periodId);
  target.searchParams.set("open", "confirm");
  return NextResponse.redirect(target);
}
