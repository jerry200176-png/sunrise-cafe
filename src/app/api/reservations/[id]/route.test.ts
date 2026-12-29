import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";
import {
  ADMIN_SESSION_COOKIE,
  createSignedAdminSession,
} from "@/lib/admin-api-auth";
import {
  updateReservationAdmin,
  deleteReservationAdmin,
  fetchReservationBranchId,
} from "@/lib/supabase-admin";
import { loadReservation, transitionReservation } from "@/lib/reservation-lifecycle";
import { PATCH, DELETE } from "./route";

vi.mock("@/lib/supabase-admin", () => ({
  updateReservationAdmin: vi.fn(),
  deleteReservationAdmin: vi.fn(),
  fetchReservationBranchId: vi.fn(),
  isAdminConfigured: vi.fn(() => true),
}));

vi.mock("@/lib/line", () => ({
  sendLineFlexMessage: vi.fn(),
  buildPaymentFlex: vi.fn(),
  buildReviewInviteFlex: vi.fn(),
  sendLineMessage: vi.fn(),
  buildReviewInviteMessage: vi.fn(),
}));

vi.mock("@/lib/payment-request-line", () => ({
  sendDepositPaymentRequest: vi.fn(async () => ({ result: "sent" })),
}));

vi.mock("@/lib/reservation-lifecycle", async (orig) => ({
  ...(await orig<typeof import("@/lib/reservation-lifecycle")>()),
  loadReservation: vi.fn(async () => ({ status: "pending" })),
  transitionReservation: vi.fn(async () => ({ ok: true, status: "confirmed", lineResult: "sent" })),
}));

vi.mock("@/lib/supabase-fetch", () => ({
  fetchSettings: vi.fn(),
}));

vi.mock("@supabase/supabase-js", () => ({
  createClient: vi.fn(() => ({
    from: vi.fn(() => ({
      select: vi.fn(() => ({
        eq: vi.fn(() => ({
          single: vi.fn(() => Promise.resolve({ data: null })),
        })),
      })),
      update: vi.fn(() => ({
        eq: vi.fn(() => Promise.resolve({ error: null })),
      })),
    })),
  })),
}));

const origPassword = process.env.ADMIN_PASSWORD;
const origSession = process.env.SESSION_SECRET;

beforeEach(() => {
  vi.clearAllMocks();
  process.env.ADMIN_PASSWORD = "pw";
  process.env.SESSION_SECRET = "sess";
  vi.mocked(fetchReservationBranchId).mockResolvedValue("b1");
});

afterEach(() => {
  process.env.ADMIN_PASSWORD = origPassword;
  process.env.SESSION_SECRET = origSession;
});

const params = Promise.resolve({ id: "res-1" });

function patchRequest(body: object, cookie?: string) {
  return new NextRequest("http://localhost/api/reservations/res-1", {
    method: "PATCH",
    headers: {
      "content-type": "application/json",
      ...(cookie ? { cookie: `${ADMIN_SESSION_COOKIE}=${cookie}` } : {}),
    },
    body: JSON.stringify(body),
  });
}

function deleteRequest(cookie?: string) {
  return new NextRequest("http://localhost/api/reservations/res-1", {
    method: "DELETE",
    headers: cookie ? { cookie: `${ADMIN_SESSION_COOKIE}=${cookie}` } : {},
  });
}

async function staffSession() {
  return createSignedAdminSession("sess", 86400, {
    role: "staff",
    branch_ids: ["b1"],
    sub: "staff-1",
  });
}

async function managerSession() {
  return createSignedAdminSession("sess", 86400, {
    role: "branch_manager",
    branch_ids: ["b1"],
    sub: "mgr-1",
  });
}

describe("PATCH /api/reservations/[id]", () => {
  it("returns 401 without auth cookie", async () => {
    const res = await PATCH(patchRequest({ notes: "updated" }), { params });
    expect(res.status).toBe(401);
    expect(updateReservationAdmin).not.toHaveBeenCalled();
  });

  it("returns 403 when staff patches non-status fields", async () => {
    const token = await staffSession();
    const res = await PATCH(patchRequest({ notes: "updated" }, token), { params });
    expect(res.status).toBe(403);
    expect(updateReservationAdmin).not.toHaveBeenCalled();
  });

  it("allows staff to patch status on assigned branch", async () => {
    const token = await staffSession();
    const res = await PATCH(patchRequest({ status: "confirmed" }, token), { params });
    expect(res.status).toBe(200);
    expect(transitionReservation).toHaveBeenCalledWith("res-1", { type: "confirm" }, expect.objectContaining({ kind: "admin" }));
    expect(updateReservationAdmin).not.toHaveBeenCalled();
  });

  it("refuses a status the transition table does not allow, writing nothing", async () => {
    const token = await staffSession();
    const res = await PATCH(patchRequest({ status: "reserved" }, token), { params });
    expect(res.status).toBe(409);
    expect(transitionReservation).not.toHaveBeenCalled();
    expect(updateReservationAdmin).not.toHaveBeenCalled();
  });

  it("restore is an explicit intent", async () => {
    const token = await managerSession();
    const res = await PATCH(patchRequest({ intent: "restore" }, token), { params });
    expect(res.status).toBe(200);
    expect(transitionReservation).toHaveBeenCalledWith("res-1", { type: "restore" }, expect.anything());
  });

  it("staff without write permission cannot restore", async () => {
    const token = await staffSession();
    const res = await PATCH(patchRequest({ intent: "restore" }, token), { params });
    expect(res.status).toBe(403);
  });

  it("allows branch_manager full patch", async () => {
    const token = await managerSession();
    const res = await PATCH(patchRequest({ notes: "updated" }, token), { params });
    expect(res.status).toBe(200);
    expect(updateReservationAdmin).toHaveBeenCalledWith("res-1", { notes: "updated" });
  });

  describe("time change (#731)", () => {
    const booked = { status: "confirmed", start_time: "2026-12-28T02:00:00Z", end_time: "2026-12-28T08:00:00Z" };
    const moved = { start_time: "2026-12-28T01:30:00Z", end_time: "2026-12-28T07:30:00Z" };

    it("an upcoming booking is rescheduled through the lifecycle, not written directly", async () => {
      vi.mocked(loadReservation).mockResolvedValueOnce(booked as never);
      const res = await PATCH(patchRequest({ ...moved, notes: "早半小時" }, await managerSession()), { params });
      expect(res.status).toBe(200);
      expect(transitionReservation).toHaveBeenCalledWith(
        "res-1",
        { type: "reschedule", start: moved.start_time, end: moved.end_time, extra: { notes: "早半小時" } },
        expect.objectContaining({ kind: "admin" })
      );
      expect(updateReservationAdmin).not.toHaveBeenCalled();
    });

    it("approving the deposit in the same edit tells the move to keep the total", async () => {
      vi.mocked(loadReservation).mockResolvedValueOnce(booked as never);
      await PATCH(patchRequest({ ...moved, is_deposit_paid: true }, await managerSession()), { params });
      expect(transitionReservation).toHaveBeenCalledWith("res-1", expect.objectContaining({ type: "reschedule", keepTotal: true }), expect.anything());
    });

    it("a refused slot is reported and the times are never written", async () => {
      vi.mocked(loadReservation).mockResolvedValueOnce(booked as never);
      vi.mocked(transitionReservation).mockResolvedValueOnce(
        { ok: false, code: "conflict", message: "該時段已被預訂", httpStatus: 409 } as never
      );
      const res = await PATCH(patchRequest(moved, await managerSession()), { params });
      expect(res.status).toBe(409);
      expect(updateReservationAdmin).not.toHaveBeenCalled();
    });

    it("re-saving the same times sends no reschedule", async () => {
      vi.mocked(loadReservation).mockResolvedValueOnce(booked as never);
      const same = { start_time: "2026-12-28T10:00:00+08:00", end_time: booked.end_time };
      const res = await PATCH(patchRequest(same, await managerSession()), { params });
      expect(res.status).toBe(200);
      expect(transitionReservation).not.toHaveBeenCalled();
      expect(updateReservationAdmin).not.toHaveBeenCalled();
    });

    it("cancelling in the same edit sends no reschedule notice", async () => {
      vi.mocked(loadReservation).mockResolvedValue(booked as never);
      const res = await PATCH(patchRequest({ ...moved, status: "cancelled" }, await managerSession()), { params });
      expect(res.status).toBe(200);
      expect(transitionReservation).toHaveBeenCalledTimes(1);
      expect(transitionReservation).toHaveBeenCalledWith("res-1", expect.objectContaining({ type: "cancel" }), expect.anything());
      expect(updateReservationAdmin).toHaveBeenCalledWith("res-1", moved);
    });

    it("a seated booking keeps the plain write", async () => {
      vi.mocked(loadReservation).mockResolvedValueOnce({ ...booked, status: "checked_in" } as never);
      const res = await PATCH(patchRequest(moved, await managerSession()), { params });
      expect(res.status).toBe(200);
      expect(transitionReservation).not.toHaveBeenCalled();
      expect(updateReservationAdmin).toHaveBeenCalledWith("res-1", moved);
    });
  });

  it("deposit_approved_* tracking columns are ignored by PATCH", async () => {
    const token = await managerSession();
    const res = await PATCH(
      patchRequest({ deposit_approved_notified_at: "2026-01-01T00:00:00Z", deposit_approved_claim_at: null }, token),
      { params }
    );
    expect(res.status).toBe(400);
    expect(updateReservationAdmin).not.toHaveBeenCalled();
  });

  it.each([
    [{ deposit_last_five: "1234a" }, "末五碼須為 5 位數字"],
    [{ deposit_last_five: "123456" }, "末五碼須為 5 位數字"],
    [{ deposit_paid_on: "09/28" }, "匯款日期格式錯誤"],
  ])("rejects malformed deposit transfer info %j", async (body, error) => {
    const token = await managerSession();
    const res = await PATCH(patchRequest(body, token), { params });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error });
    expect(updateReservationAdmin).not.toHaveBeenCalled();
  });
});

describe("DELETE /api/reservations/[id]", () => {
  it("returns 403 for staff without cancel permission", async () => {
    const token = await staffSession();
    const res = await DELETE(deleteRequest(token), { params });
    expect(res.status).toBe(403);
    expect(deleteReservationAdmin).not.toHaveBeenCalled();
  });

  it("allows branch_manager to delete", async () => {
    const token = await managerSession();
    const res = await DELETE(deleteRequest(token), { params });
    expect(res.status).toBe(200);
    expect(deleteReservationAdmin).toHaveBeenCalledWith("res-1");
  });
});
