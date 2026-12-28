import { runNotificationTasks } from "@/jobs/run-notification-tasks";
import {
  db,
  type StorageBillingPeriod,
  type StorageGroup,
} from "@/lib/storage";
import { enqueueTask } from "@/lib/tasks/queue";

/**
 * record that a member says they paid. in a group that trusts its members the
 * payment is settled at once and the admin gets no message; adminConfirmedAt
 * stays empty so it is visible that nobody checked it
 */
export async function recordMemberPaid(params: {
  group: StorageGroup | null;
  periodId: string;
  memberId: string;
}): Promise<StorageBillingPeriod> {
  const { group, periodId, memberId } = params;
  const trusted = group?.billing.trustMembers === true;
  const store = await db();

  // targeted single-payment update so concurrent confirms can't overwrite
  // each other's status changes
  const period = await store.updatePaymentStatus(periodId, memberId, {
    status: trusted ? "confirmed" : "member_confirmed",
    memberConfirmedAt: new Date(),
  });

  if (group && !trusted) {
    await enqueueTask({
      type: "admin_confirmation_request",
      runAt: new Date(),
      payload: { groupId: group.id, billingPeriodId: periodId, memberId },
    });
    await runNotificationTasks({ limit: 5 });
  }

  return period;
}
