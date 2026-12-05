import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  ctx: { user_id: "u1", role: "staff", branch_ids: ["b1"], legacy: false },
  update: vi.fn(async () => {}),
  branch: vi.fn(async (): Promise<string | null> => "b1"),
}));
vi.mock("@/lib/admin-api-auth", () => ({
  requireAdminApiAuth: vi.fn(async () => null),
  getAdminContext: vi.fn(async () => mocks.ctx),
}));
vi.mock("@/lib/supabase-admin", () => ({
  isAdminConfigured: () => true,
  updateReservationAdmin: mocks.update,
  fetchReservationBranchId: mocks.branch,
}));

import { PATCH } from "./route";

const call = () => PATCH(new NextRequest("http://localhost/api/admin/reminders/r1", { method: "PATCH" }), { params: Promise.resolve({ id: "r1" }) });

describe("PATCH /api/admin/reminders/[id] (#599)", () => {
  beforeEach(() => { mocks.update.mockClear(); mocks.branch.mockResolvedValue("b1"); });

  it("lets staff of the booking's branch mark it notified", async () => {
    expect((await call()).status).toBe(200);
    expect(mocks.update).toHaveBeenCalledWith("r1", { is_notified: true });
  });

  it("refuses staff of another branch and changes nothing", async () => {
    mocks.branch.mockResolvedValue("b2");
    expect((await call()).status).toBe(403);
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it("returns 404 when the booking has no branch", async () => {
    mocks.branch.mockResolvedValue(null);
    expect((await call()).status).toBe(404);
    expect(mocks.update).not.toHaveBeenCalled();
  });
});
