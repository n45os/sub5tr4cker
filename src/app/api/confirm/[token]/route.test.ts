import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "./route";

vi.mock("@/lib/tokens", () => ({
  verifyConfirmationToken: vi.fn(),
  createMemberPortalToken: vi.fn(() => Promise.resolve("portal-token")),
  getMemberPortalUrl: vi.fn((t: string) =>
    Promise.resolve(`https://app.example.com/member/${t}`)
  ),
}));

vi.mock("@/lib/settings/service", () => ({
  getSetting: vi.fn(() => Promise.resolve("https://app.example.com")),
}));

// a mutation through the store would be a bug, so fail loudly if it is touched
vi.mock("@/lib/storage", () => ({
  db: vi.fn(() => {
    throw new Error("GET /api/confirm must not touch storage");
  }),
}));

const { verifyConfirmationToken } = await import("@/lib/tokens");

function call(token: string) {
  return GET(new NextRequest(`https://app.example.com/api/confirm/${token}`), {
    params: Promise.resolve({ token }),
  });
}

describe("GET /api/confirm/[token]", () => {
  beforeEach(() => {
    vi.mocked(verifyConfirmationToken).mockReset();
  });

  it("redirects an invalid token to the link-expired page", async () => {
    vi.mocked(verifyConfirmationToken).mockResolvedValue(null);
    const res = await call("bad");
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe(
      "https://app.example.com/link-expired"
    );
  });

  it("redirects a valid token to the portal confirm dialog without mutating", async () => {
    vi.mocked(verifyConfirmationToken).mockResolvedValue({
      memberId: "m1",
      groupId: "g1",
      periodId: "p1",
    } as never);
    const res = await call("good");
    const location = new URL(res.headers.get("location")!);
    expect(location.pathname).toBe("/member/portal-token");
    expect(location.searchParams.get("pay")).toBe("p1");
    expect(location.searchParams.get("open")).toBe("confirm");
  });
});
