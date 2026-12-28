import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/storage", () => ({ db: vi.fn() }));
vi.mock("@/lib/tasks/queue", () => ({ enqueueTask: vi.fn() }));
vi.mock("@/jobs/run-notification-tasks", () => ({ runNotificationTasks: vi.fn() }));

import { db, type StorageGroup } from "@/lib/storage";
import { enqueueTask } from "@/lib/tasks/queue";
import { recordMemberPaid } from "./member-confirm";

const updatePaymentStatus = vi.fn();

function group(trustMembers?: boolean) {
  return { id: "g1", billing: { trustMembers } } as StorageGroup;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(db).mockResolvedValue({ updatePaymentStatus } as never);
});

describe("recordMemberPaid", () => {
  it("waits for the admin and tells them by default", async () => {
    await recordMemberPaid({ group: group(), periodId: "p1", memberId: "m1" });
    expect(updatePaymentStatus.mock.calls[0][2].status).toBe("member_confirmed");
    expect(enqueueTask).toHaveBeenCalledTimes(1);
  });

  it("settles at once without a message when members are trusted", async () => {
    await recordMemberPaid({ group: group(true), periodId: "p1", memberId: "m1" });
    const update = updatePaymentStatus.mock.calls[0][2];
    expect(update.status).toBe("confirmed");
    expect(update).not.toHaveProperty("adminConfirmedAt");
    expect(enqueueTask).not.toHaveBeenCalled();
  });
});
