import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase-admin", () => ({
  isAdminConfigured: vi.fn(() => true),
  fetchBranches: vi.fn(),
  fetchReservationsForReminder: vi.fn(),
  fetchTomorrowsReservations: vi.fn(),
  updateReservationAdmin: vi.fn(async () => ({})),
}));

vi.mock("@/lib/line-notify", () => ({
  isLineConfigured: vi.fn(() => true),
  sendLineMessage: vi.fn(async () => {}),
  sendLineMessageToGroup: vi.fn(async () => {}),
  sendLineFlex: vi.fn(async () => {}),
  sendLineFlexToGroup: vi.fn(async () => {}),
  buildReminderDigestFlexChunks: vi.fn(() => [{ type: "bubble" }]),
  LineInformationalSuppressedError: class extends Error {
    readonly reason: string;
    constructor(reason: string) {
      super(reason);
      this.reason = reason;
    }
  },
}));

vi.mock("@/lib/line", () => ({
  sendLineFlexMessage: vi.fn(async () => {}),
  buildReminderFlex: vi.fn(() => ({ type: "bubble" })),
}));

vi.mock("@/lib/line-delivery", () => ({
  claimLineReminderDelivery: vi.fn(async () => ({ available: false, id: null })),
  markLineReminderDelivery: vi.fn(async () => {}),
  safeLineDeliveryError: vi.fn((error: unknown) => String(error)),
}));

vi.mock("@/lib/attendance-token", () => ({
  signAttendanceToken: vi.fn(() => "tok"),
}));

vi.mock("@/lib/lookup-token", () => ({
  signLookupToken: vi.fn(() => "lookup-tok"),
  isLookupSigningConfigured: vi.fn(() => true),
}));

vi.mock("@/lib/job-runs", async () => {
  const actual = await vi.importActual<typeof import("@/lib/job-runs")>("@/lib/job-runs");
  return {
    ...actual,
    findSuccessfulSendLineRunToday: vi.fn(async () => null),
    findRecentSendLineHeartbeat: vi.fn(async () => false),
  };
});

import {
  alreadyNotifiedCronMessage,
  emptyCatMessage,
  runSendLineReminder,
} from "./send-line-reminder";
import {
  fetchBranches,
  fetchReservationsForReminder,
  fetchTomorrowsReservations,
  updateReservationAdmin,
} from "@/lib/supabase-admin";
import {
  isLineConfigured,
  sendLineMessage,
  sendLineMessageToGroup,
  sendLineFlex,
  sendLineFlexToGroup,
} from "@/lib/line-notify";
import { sendLineFlexMessage } from "@/lib/line";
import { claimLineReminderDelivery, markLineReminderDelivery } from "@/lib/line-delivery";
import { findRecentSendLineHeartbeat, findSuccessfulSendLineRunToday } from "@/lib/job-runs";

describe("alreadyNotifiedCronMessage / emptyCatMessage", () => {
  it("includes count and is stable shape", () => {
    const msg = alreadyNotifiedCronMessage(3, new Date("2026-07-16T12:00:00Z"));
    expect(msg).toContain("共 3 筆");
    expect(msg).toContain("皆已通知過");
  });

  it("picks a cat message", () => {
    expect(emptyCatMessage(() => 0)).toContain("喵");
  });
});

describe("runSendLineReminder — sent=0 regression", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    // Scheduled tests run inside the valid Vercel cron window.
    vi.setSystemTime(new Date("2026-09-04T12:30:00.000Z"));
    vi.clearAllMocks();
    vi.mocked(findSuccessfulSendLineRunToday).mockResolvedValue(null);
    vi.mocked(findRecentSendLineHeartbeat).mockResolvedValue(false);
    vi.mocked(fetchBranches).mockResolvedValue([]);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("sends already-notified heartbeat instead of silence when tomorrow exists", async () => {
    vi.mocked(fetchReservationsForReminder).mockResolvedValue([]);
    vi.mocked(fetchTomorrowsReservations).mockResolvedValue([
      { id: "r1", is_notified: true, is_deposit_paid: true },
      { id: "r2", is_notified: true, is_deposit_paid: true },
    ] as never);

    const res = await runSendLineReminder({
      sendHeartbeatOnEmpty: true,
      trigger_source: "cron",
    });
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.sent).toBe(1);
    expect(json.result).toBe("already_notified");
    expect(json.heartbeat).toBe("already_notified");
    expect(sendLineMessage).toHaveBeenCalledTimes(1);
    expect(String(vi.mocked(sendLineMessage).mock.calls[0]![0])).toContain("皆已通知過");
  });

  it("sends cat message when no tomorrow reservations", async () => {
    vi.mocked(fetchReservationsForReminder).mockResolvedValue([]);
    vi.mocked(fetchTomorrowsReservations).mockResolvedValue([]);

    const res = await runSendLineReminder({
      sendHeartbeatOnEmpty: true,
      trigger_source: "cron",
    });
    const json = await res.json();

    expect(json.result).toBe("empty_cat");
    expect(json.heartbeat).toBe("cat");
    expect(sendLineMessage).toHaveBeenCalledTimes(1);
  });

  it("cooldowns an unchanged empty state without removing the heartbeat path", async () => {
    vi.mocked(findRecentSendLineHeartbeat).mockResolvedValue(true);
    vi.mocked(fetchReservationsForReminder).mockResolvedValue([]);
    vi.mocked(fetchTomorrowsReservations).mockResolvedValue([]);

    const res = await runSendLineReminder({
      sendHeartbeatOnEmpty: true,
      trigger_source: "cron",
    });
    const json = await res.json();

    expect(json.ok).toBe(true);
    expect(json.sent).toBe(0);
    expect(json.heartbeat).toBe("none");
    expect(sendLineMessage).not.toHaveBeenCalled();
  });

  it("records an empty legacy run without claiming a heartbeat or calling LINE", async () => {
    vi.mocked(fetchReservationsForReminder).mockResolvedValue([]);

    const res = await runSendLineReminder({ sendHeartbeatOnEmpty: false, trigger_source: "cron" });
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json).toMatchObject({ ok: true, sent: 0, result: "no_eligible", heartbeat: "none", accepted_count: 0, delivery_certainty: "not_attempted", reminder_evidence: { status: "succeeded_with_zero_work" } });
    expect(sendLineMessage).not.toHaveBeenCalled();
    expect(sendLineMessageToGroup).not.toHaveBeenCalled();
    expect(sendLineFlexToGroup).not.toHaveBeenCalled();
    expect(fetchTomorrowsReservations).not.toHaveBeenCalled();
  });

  it("does not send an empty heartbeat to any configured store", async () => {
    vi.mocked(fetchBranches).mockResolvedValue([
      { id: "b1", name: "大安", line_group_id: "G1" },
      { id: "b2", name: "其他", line_group_id: "G2" },
    ] as never);
    vi.mocked(fetchReservationsForReminder).mockResolvedValue([]);

    const res = await runSendLineReminder({ sendHeartbeatOnEmpty: false, trigger_source: "cron" });
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json).toMatchObject({ ok: true, sent: 0, result: "no_eligible", heartbeat: "none", accepted_count: 0, reminder_evidence: { status: "succeeded_with_zero_work" } });
    expect(sendLineMessage).not.toHaveBeenCalled();
    expect(sendLineMessageToGroup).not.toHaveBeenCalled();
    expect(sendLineFlexToGroup).not.toHaveBeenCalled();
  });

  it("still sends a real reservation reminder while empty heartbeats are disabled", async () => {
    vi.mocked(fetchBranches).mockResolvedValue([{ id: "b1", name: "大安", line_group_id: "G1" }] as never);
    vi.mocked(fetchReservationsForReminder).mockResolvedValue([{
      id: "pending-1", booking_code: "A1", start_time: "2026-09-05T10:00:00+08:00",
      end_time: "2026-09-05T11:00:00+08:00", customer_name: "測試", phone: "0912",
      room: { name: "包廂1", branch_id: "b1", branch: { id: "b1", name: "大安" } },
    }] as never);

    const res = await runSendLineReminder({ sendHeartbeatOnEmpty: false, trigger_source: "cron" });
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json).toMatchObject({ ok: true, sent: 1, result: "sent", heartbeat: "digest" });
    expect(sendLineFlexToGroup).toHaveBeenCalledTimes(1);
    expect(updateReservationAdmin).toHaveBeenCalledWith("pending-1", { is_notified: true });
    expect(sendLineMessageToGroup).not.toHaveBeenCalled();
  });

  it("does not turn a reservation query failure into a cat message", async () => {
    vi.mocked(fetchReservationsForReminder).mockRejectedValue(
      new Error("Supabase reservations unavailable")
    );

    const res = await runSendLineReminder({
      sendHeartbeatOnEmpty: true,
      trigger_source: "cron",
    });
    const json = await res.json();

    expect(res.status).toBe(500);
    expect(json.result).toBe("error");
    expect(json.error).toContain("Supabase reservations unavailable");
    expect(sendLineMessage).not.toHaveBeenCalled();
  });

  it("does not turn the all-tomorrow verification failure into a cat message", async () => {
    vi.mocked(fetchReservationsForReminder).mockResolvedValue([]);
    vi.mocked(fetchTomorrowsReservations).mockRejectedValue(
      new Error("Supabase tomorrow query unavailable")
    );

    const res = await runSendLineReminder({
      sendHeartbeatOnEmpty: true,
      trigger_source: "cron",
    });
    const json = await res.json();

    expect(res.status).toBe(500);
    expect(json.result).toBe("error");
    expect(json.error).toContain("Supabase tomorrow query unavailable");
    expect(sendLineMessage).not.toHaveBeenCalled();
  });

  it("sends an already-notified heartbeat when tomorrow has unpaid reservations", async () => {
    vi.mocked(fetchReservationsForReminder).mockResolvedValue([]);
    vi.mocked(fetchTomorrowsReservations).mockResolvedValue([
      { id: "unpaid-1", is_notified: false, is_deposit_paid: false },
    ] as never);

    const res = await runSendLineReminder({
      sendHeartbeatOnEmpty: true,
      trigger_source: "cron",
    });
    const json = await res.json();

    expect(json.result).toBe("already_notified");
    expect(json.sent).toBe(1);
    expect(sendLineMessage).toHaveBeenCalledTimes(1);
    expect(String(vi.mocked(sendLineMessage).mock.calls[0]![0])).toContain("共 1 筆");
  });
});

describe("runSendLineReminder — duplicated cron regression", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    // GitHub backup runs after the primary Vercel window.
    vi.setSystemTime(new Date("2026-09-04T13:30:00.000Z"));
    vi.clearAllMocks();
    vi.mocked(fetchBranches).mockResolvedValue([]);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("skips LINE when a successful run already exists today", async () => {
    vi.mocked(findSuccessfulSendLineRunToday).mockResolvedValue({
      id: "prior-1",
      started_at: "2026-07-16T12:05:00Z",
      metadata: { result: "sent" },
    });

    const res = await runSendLineReminder({
      sendHeartbeatOnEmpty: true,
      enforceDayIdempotency: true,
      trigger_source: "github",
    });
    const json = await res.json();

    expect(json.result).toBe("duplicate_skip");
    expect(json.duplicate).toBe(true);
    expect(sendLineMessage).not.toHaveBeenCalled();
    expect(sendLineFlexToGroup).not.toHaveBeenCalled();
    expect(fetchReservationsForReminder).not.toHaveBeenCalled();
  });
});

describe("runSendLineReminder — retry regression", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-09-04T12:30:00.000Z"));
    vi.clearAllMocks();
    vi.mocked(findSuccessfulSendLineRunToday).mockResolvedValue(null);
    vi.mocked(fetchBranches).mockResolvedValue([
      { id: "b1", name: "大安店", line_group_id: "G123" },
    ] as never);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("skips a delayed scheduled run after midnight without querying or sending", async () => {
    vi.setSystemTime(new Date("2026-09-04T16:52:31.938Z"));

    const res = await runSendLineReminder({
      sendHeartbeatOnEmpty: true,
      enforceDayIdempotency: true,
      trigger_source: "github",
    });
    const json = await res.json();

    expect(json.result).toBe("schedule_window_skip");
    expect(json.taipei_date).toBe("2026-09-05");
    expect(json.sent_count).toBe(0);
    expect(fetchReservationsForReminder).not.toHaveBeenCalled();
    expect(fetchTomorrowsReservations).not.toHaveBeenCalled();
    expect(sendLineMessage).not.toHaveBeenCalled();
    expect(sendLineFlexToGroup).not.toHaveBeenCalled();
  });

  it("sends one digest per store when a guest has bookings at two stores", async () => {
    const row = (id: string, branchId: string, name: string) => ({
      id, booking_code: id, start_time: "2026-07-17T10:00:00+08:00", end_time: "2026-07-17T12:00:00+08:00",
      customer_name: "A", phone: "0912", line_user_id: "U1", is_deposit_paid: true,
      room: { name: "包廂1", branch_id: branchId, branch: { id: branchId, name } },
    });
    vi.mocked(fetchReservationsForReminder).mockResolvedValue(
      [row("d1", "b-daan", "大安店"), row("t1", "b-tongde", "同德店"), row("d2", "b-daan", "大安店")] as never
    );

    await runSendLineReminder({ sendHeartbeatOnEmpty: true, enforceDayIdempotency: true, trigger_source: "cron" });

    const guestCalls = vi.mocked(sendLineFlexMessage).mock.calls.filter(([, alt]) => String(alt).startsWith("明日訂位提醒"));
    expect(guestCalls.map((call) => call[3])).toEqual([{ reservationId: "d1" }, { reservationId: "t1" }]);
  });

  it("only sends pending rows and marks them notified (idempotent retry)", async () => {
    const pending = [
      {
        id: "p1",
        booking_code: "A1",
        start_time: "2026-07-17T10:00:00+08:00",
        end_time: "2026-07-17T12:00:00+08:00",
        customer_name: "A",
        phone: "0912",
        line_user_id: "U1",
        is_deposit_paid: true,
        room: { name: "包廂1", branch_id: "b1", branch: { id: "b1", name: "大安店" } },
      },
    ];
    vi.mocked(fetchReservationsForReminder).mockResolvedValue(pending as never);

    const res = await runSendLineReminder({
      sendHeartbeatOnEmpty: true,
      enforceDayIdempotency: true,
      trigger_source: "cron",
    });
    const json = await res.json();

    expect(json.result).toBe("sent");
    expect(json.sent_count).toBe(2);
    expect(json.guest_sent_count).toBe(1);
    expect(sendLineFlexToGroup).toHaveBeenCalled();
    expect(updateReservationAdmin).toHaveBeenCalledWith("p1", { is_notified: true });
    expect(sendLineFlexMessage).toHaveBeenCalledWith("U1", "明日訂位提醒", expect.anything(), { reservationId: "p1" });

    // Second call with empty pending = already notified path, no digest re-send
    vi.clearAllMocks();
    vi.mocked(findSuccessfulSendLineRunToday).mockResolvedValue(null);
    vi.mocked(fetchBranches).mockResolvedValue([
      { id: "b1", name: "大安店", line_group_id: "G123" },
    ] as never);
    vi.mocked(fetchReservationsForReminder).mockResolvedValue([]);
    vi.mocked(fetchTomorrowsReservations).mockResolvedValue([
      {
        id: "p1",
        is_deposit_paid: true,
        room: { name: "包廂1", branch_id: "b1", branch: { id: "b1", name: "大安店" } },
      },
    ] as never);

    const res2 = await runSendLineReminder({
      sendHeartbeatOnEmpty: true,
      enforceDayIdempotency: false,
      trigger_source: "cron",
    });
    const json2 = await res2.json();
    expect(json2.result).toBe("already_notified");
    expect(sendLineFlexToGroup).not.toHaveBeenCalled();
    expect(sendLineMessageToGroup).toHaveBeenCalled();
  });

  it("batches multiple D-1 reservations for one guest into one personal push", async () => {
    vi.mocked(fetchBranches).mockResolvedValue([
      { id: "b1", name: "大安店", line_group_id: "G123" },
    ] as never);
    vi.mocked(fetchReservationsForReminder).mockResolvedValue([
      {
        id: "p1",
        booking_code: "A1",
        start_time: "2026-07-17T10:00:00+08:00",
        end_time: "2026-07-17T12:00:00+08:00",
        customer_name: "A",
        phone: "0912",
        line_user_id: "U1",
        is_deposit_paid: true,
        room: { name: "包廂1", branch_id: "b1", branch: { id: "b1", name: "大安店" } },
      },
      {
        id: "p2",
        booking_code: "A2",
        start_time: "2026-07-17T14:00:00+08:00",
        end_time: "2026-07-17T16:00:00+08:00",
        customer_name: "A",
        phone: "0912",
        line_user_id: "U1",
        is_deposit_paid: true,
        room: { name: "包廂2", branch_id: "b1", branch: { id: "b1", name: "大安店" } },
      },
    ] as never);

    const res = await runSendLineReminder({ trigger_source: "cron" });
    const json = await res.json();

    expect(json.sent_count).toBe(2);
    expect(json.guest_sent_count).toBe(1);
    expect(sendLineFlexMessage).toHaveBeenCalledTimes(1);
  });

  it("reports not-ok with a warning when guest reminders are skipped for signing", async () => {
    const { isLookupSigningConfigured } = await import("@/lib/lookup-token");
    vi.mocked(isLookupSigningConfigured).mockReturnValueOnce(false);
    vi.mocked(fetchBranches).mockResolvedValue([
      { id: "b1", name: "大安店", line_group_id: "G123" },
    ] as never);
    vi.mocked(fetchReservationsForReminder).mockResolvedValue([
      {
        id: "p1", booking_code: "A1",
        start_time: "2026-07-17T10:00:00+08:00", end_time: "2026-07-17T12:00:00+08:00",
        customer_name: "A", phone: "0912", line_user_id: "U1", is_deposit_paid: true,
        room: { name: "包廂1", branch_id: "b1", branch: { id: "b1", name: "大安店" } },
      },
    ] as never);

    const json = await (await runSendLineReminder({ trigger_source: "cron" })).json();

    expect(json.ok).toBe(false);
    expect(json.warning).toBe("guest_signing_unconfigured");
    expect(json.guest_skipped_signing).toBe(1);
    expect(json.guest_sent_count).toBe(0);
    expect(sendLineFlexMessage).not.toHaveBeenCalled();
  });

  it("includes unpaid reservations in the group reminder", async () => {
    const unpaid = {
      id: "unpaid-1",
      booking_code: "UNPAID",
      start_time: "2026-07-17T10:00:00+08:00",
      end_time: "2026-07-17T12:00:00+08:00",
      customer_name: "Unpaid",
      phone: "0912",
      line_user_id: null,
      is_deposit_paid: false,
      room: { name: "包廂1", branch_id: "b1", branch: { id: "b1", name: "大安店" } },
    };
    vi.mocked(fetchReservationsForReminder).mockResolvedValue([unpaid] as never);

    const res = await runSendLineReminder({
      enforceDayIdempotency: true,
      trigger_source: "cron",
    });
    const json = await res.json();

    expect(json.sent_count).toBe(1);
    expect(json.guest_sent_count).toBe(0);
    expect(sendLineFlexToGroup).toHaveBeenCalledTimes(1);
    expect(updateReservationAdmin).toHaveBeenCalledWith("unpaid-1", { is_notified: true });
  });
});

describe("runSendLineReminder — staff/guest fault isolation (#471)", () => {
  const paidGuestRow = (id: string, userId: string, branchId = "b1") => ({
    id,
    booking_code: id.toUpperCase(),
    start_time: "2026-07-17T10:00:00+08:00",
    end_time: "2026-07-17T12:00:00+08:00",
    customer_name: "Test Guest",
    phone: "0900",
    line_user_id: userId,
    is_deposit_paid: true,
    room: { name: "包廂1", branch_id: branchId, branch: { id: branchId, name: "大安店" } },
  });

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-09-04T12:30:00.000Z"));
    vi.clearAllMocks();
    vi.mocked(findSuccessfulSendLineRunToday).mockResolvedValue(null);
    vi.mocked(findRecentSendLineHeartbeat).mockResolvedValue(false);
    vi.mocked(isLineConfigured).mockReturnValue(true);
    vi.mocked(claimLineReminderDelivery).mockResolvedValue({ available: false, id: null });
    vi.mocked(markLineReminderDelivery).mockResolvedValue(undefined);
    vi.mocked(sendLineFlexToGroup).mockResolvedValue(undefined);
    vi.mocked(sendLineFlexMessage).mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("limits manual group, guest, claims, writes and counts to the selected store", async () => {
    vi.mocked(fetchBranches).mockResolvedValue([
      { id: "b1", name: "大安店", line_group_id: "G1" },
      { id: "b2", name: "大安店", line_group_id: "G2" },
    ] as never);
    vi.mocked(fetchReservationsForReminder).mockResolvedValue([
      paidGuestRow("p1", "U1"),
      paidGuestRow("p2", "U1", "b2"),
      paidGuestRow("p3", "U3", "b2"),
      { ...paidGuestRow("p4", "U4"), room: null },
      { ...paidGuestRow("p5", "U5"), room: { branch_id: "b1", branch: { id: "b2" } } },
      { ...paidGuestRow("p6", "U6"), room: { branch: { name: "大安店" } } },
      { ...paidGuestRow("p7", "U7"), branch_id: "b2" },
    ] as never);
    const result = await runSendLineReminder({ branchId: "b1", trigger_source: "manual" });
    expect(await result.json()).toMatchObject({ ok: true, reservation_count: 1, guest_sent_count: 1 });
    expect(sendLineFlexToGroup).toHaveBeenCalledTimes(1);
    expect(sendLineFlexToGroup).toHaveBeenCalledWith(expect.anything(), expect.anything(), "G1");
    expect(sendLineFlex).not.toHaveBeenCalled();
    expect(sendLineFlexMessage).toHaveBeenCalledTimes(1);
    expect(sendLineFlexMessage).toHaveBeenCalledWith("U1", "明日訂位提醒", expect.anything(), { reservationId: "p1" });
    expect(vi.mocked(claimLineReminderDelivery).mock.calls.map(([claim]) => claim.reservationId)).toEqual(["p1", "p1"]);
    expect(vi.mocked(updateReservationAdmin).mock.calls.map(([id]) => id)).toEqual(["p1", "p1"]);
  });

  it.each(["gone", "b1", ""])("does not substitute a global group for unavailable manual destination %s", async (branchId) => {
    vi.mocked(fetchBranches).mockResolvedValue([{ id: "b1", name: "大安店", line_group_id: null }] as never);
    vi.mocked(fetchReservationsForReminder).mockResolvedValue([paidGuestRow("p1", "U1")] as never);
    const res = await runSendLineReminder({ branchId, trigger_source: "manual" });
    expect(res.status).toBe(409);
    expect(fetchReservationsForReminder).not.toHaveBeenCalled();
    expect(claimLineReminderDelivery).not.toHaveBeenCalled();
    expect(sendLineFlexMessage).not.toHaveBeenCalled();
    expect(sendLineFlex).not.toHaveBeenCalled();
    expect(updateReservationAdmin).not.toHaveBeenCalled();
  });

  it("allows the next scheduled run to reach the other store after a manual run", async () => {
    vi.mocked(fetchBranches).mockResolvedValue([
      { id: "b1", name: "甲店", line_group_id: "G1" },
      { id: "b2", name: "乙店", line_group_id: "G2" },
    ] as never);
    const pending = new Map([
      ["p1", paidGuestRow("p1", "U1")],
      ["p2", paidGuestRow("p2", "U2", "b2")],
    ]);
    vi.mocked(fetchReservationsForReminder).mockResolvedValueOnce(Array.from(pending.values()) as never);
    const manual = await runSendLineReminder({ branchId: "b1", trigger_source: "manual" });
    expect(await manual.json()).toMatchObject({ ok: true, reservation_count: 1, guest_sent_count: 1 });
    expect(findSuccessfulSendLineRunToday).not.toHaveBeenCalled();
    for (const [id, change] of vi.mocked(updateReservationAdmin).mock.calls) {
      if (change.d1_guest_reminder_sent_at) pending.delete(id);
    }
    expect(Array.from(pending.keys())).toEqual(["p2"]);
    vi.mocked(fetchReservationsForReminder).mockResolvedValueOnce(Array.from(pending.values()) as never);
    const scheduled = await runSendLineReminder({ trigger_source: "cron", enforceDayIdempotency: true });
    expect(await scheduled.json()).toMatchObject({ ok: true, reservation_count: 1, guest_sent_count: 1 });
    expect(findSuccessfulSendLineRunToday).toHaveBeenCalledOnce();
    expect(vi.mocked(sendLineFlexToGroup).mock.calls.map((call) => call[2])).toEqual(["G1", "G2"]);
    expect(vi.mocked(sendLineFlexMessage).mock.calls.map((call) => call[0])).toEqual(["U1", "U2"]);
    expect(sendLineFlex).not.toHaveBeenCalled();
  });

  it("does not retry an already accepted staff digest for a guest-only retry", async () => {
    vi.mocked(fetchBranches).mockResolvedValue([{ id: "b1", name: "大安店", line_group_id: "G1" }] as never);
    vi.mocked(fetchReservationsForReminder).mockResolvedValue([
      { ...paidGuestRow("p1", "U1"), is_notified: true },
    ] as never);
    const res = await runSendLineReminder({ branchId: "b1" });
    expect(await res.json()).toMatchObject({ ok: true, guest_sent_count: 1 });
    expect(sendLineFlexToGroup).not.toHaveBeenCalled();
    expect(sendLineFlex).not.toHaveBeenCalled();
    expect(sendLineFlexMessage).toHaveBeenCalledTimes(1);
  });

  it("still delivers guest D-1 reminders when legacy staff LINE config is missing", async () => {
    vi.mocked(fetchBranches).mockResolvedValue([]);
    vi.mocked(isLineConfigured).mockReturnValue(false);
    vi.mocked(fetchReservationsForReminder).mockResolvedValue([paidGuestRow("p1", "U1")] as never);

    const res = await runSendLineReminder({ trigger_source: "cron" });
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.ok).toBe(false);
    expect(json.result).toBe("partial");
    expect(json.guest_sent_count).toBe(1);
    expect(json.rejected_count).toBe(1);
    expect(json.error).toContain("LINE_CHANNEL_ACCESS_TOKEN");
    expect(sendLineFlexMessage).toHaveBeenCalledTimes(1);
  });

  it("returns 503 when legacy staff LINE config is missing and no guests are eligible", async () => {
    vi.mocked(fetchBranches).mockResolvedValue([]);
    vi.mocked(isLineConfigured).mockReturnValue(false);
    vi.mocked(fetchReservationsForReminder).mockResolvedValue([]);

    const res = await runSendLineReminder({ trigger_source: "cron" });
    const json = await res.json();

    expect(res.status).toBe(503);
    expect(json.ok).toBe(false);
    expect(json.result).toBe("error");
    expect(sendLineFlexMessage).not.toHaveBeenCalled();
  });

  it("still delivers guest D-1 reminders when staff group push fails with 429 quota rejection", async () => {
    vi.mocked(fetchBranches).mockResolvedValue([
      { id: "b1", name: "大安店", line_group_id: "G123" },
    ] as never);
    vi.mocked(fetchReservationsForReminder).mockResolvedValue([paidGuestRow("p1", "U1")] as never);
    vi.mocked(sendLineFlexToGroup).mockRejectedValueOnce(new Error("LINE API 錯誤 (429): quota exceeded"));

    const res = await runSendLineReminder({ trigger_source: "cron" });
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.ok).toBe(false);
    expect(json.result).toBe("partial");
    expect(json.guest_sent_count).toBe(1);
    expect(json.rejected_count).toBe(1);
    expect(sendLineFlexMessage).toHaveBeenCalledTimes(1);
  });

  it("still delivers guest D-1 reminders when staff claim or settlement throws", async () => {
    vi.mocked(fetchBranches).mockResolvedValue([
      { id: "b1", name: "大安店", line_group_id: "G123" },
    ] as never);
    vi.mocked(fetchReservationsForReminder).mockResolvedValue([paidGuestRow("p1", "U1")] as never);
    vi.mocked(claimLineReminderDelivery).mockImplementation(async (input) => {
      if (input.recipientType === "group") throw new Error("staff ledger unavailable");
      return { available: true, id: "guest-claim-1" };
    });

    const res = await runSendLineReminder({ trigger_source: "cron" });
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.ok).toBe(false);
    expect(json.result).toBe("partial");
    expect(json.guest_sent_count).toBe(1);
    expect(json.rejected_count).toBe(1);
    expect(sendLineFlexToGroup).not.toHaveBeenCalled();
    expect(sendLineFlexMessage).toHaveBeenCalledTimes(1);
    expect(markLineReminderDelivery).toHaveBeenCalledWith("guest-claim-1", {
      status: "sent",
      error: null,
    });
  });

  it("isolates one guest claim or send failure from other guests and settles partial claims", async () => {
    vi.mocked(fetchBranches).mockResolvedValue([
      { id: "b1", name: "大安店", line_group_id: "G123" },
    ] as never);
    vi.mocked(fetchReservationsForReminder).mockResolvedValue([
      paidGuestRow("p1", "U1"),
      paidGuestRow("p2", "U1"),
      paidGuestRow("p3", "U2"),
    ] as never);
    vi.mocked(claimLineReminderDelivery).mockImplementation(async (input) => {
      if (input.recipientType === "group") return { available: true, id: `grp-${input.reservationId}` };
      if (input.reservationId === "p1") return { available: true, id: "guest-p1" };
      if (input.reservationId === "p2") throw new Error("claim failed on second row");
      return { available: true, id: "guest-p3" };
    });

    const res = await runSendLineReminder({ trigger_source: "cron" });
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.ok).toBe(false);
    expect(json.result).toBe("partial");
    expect(json.guest_sent_count).toBe(1);
    expect(json.rejected_count).toBe(1);
    // p1's partial claim was rolled back to failed so a retry can pick it up.
    expect(markLineReminderDelivery).toHaveBeenCalledWith("guest-p1", {
      status: "failed",
      error: expect.stringContaining("claim failed on second row"),
    });
    // U2 still received its reminder independently.
    expect(sendLineFlexMessage).toHaveBeenCalledTimes(1);
    expect(sendLineFlexMessage).toHaveBeenCalledWith(
      "U2",
      "明日訂位提醒",
      expect.anything(),
      { reservationId: "p3" }
    );
  });

  it("still delivers guest reminders when another branch's empty heartbeat lookup throws", async () => {
    vi.mocked(fetchBranches).mockResolvedValue([
      { id: "b-empty", name: "空分店", line_group_id: "G-empty" },
      { id: "b1", name: "大安店", line_group_id: "G123" },
    ] as never);
    vi.mocked(fetchReservationsForReminder).mockResolvedValue([paidGuestRow("p1", "U1", "b1")] as never);
    vi.mocked(fetchTomorrowsReservations).mockResolvedValue([paidGuestRow("p1", "U1", "b1")] as never);
    vi.mocked(findRecentSendLineHeartbeat).mockRejectedValueOnce(new Error("job_runs unavailable"));

    const res = await runSendLineReminder({ sendHeartbeatOnEmpty: true, trigger_source: "cron" });
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.guest_sent_count).toBe(1);
    expect(sendLineFlexToGroup).toHaveBeenCalledTimes(1);
    expect(sendLineFlexMessage).toHaveBeenCalledTimes(1);
  });

  it("populates error_class and safe_error_summary on LINE HTTP 429 provider rejection", async () => {
    vi.setSystemTime(new Date("2026-09-04T13:15:00.000Z"));
    vi.mocked(fetchBranches).mockResolvedValue([
      { id: "b1", name: "大安店", line_group_id: "G123" },
    ] as never);
    vi.mocked(fetchReservationsForReminder).mockResolvedValue([
      { id: "r1", start_time: "2026-09-05T02:00:00Z", room: { name: "A", branch_id: "b1", branch: { id: "b1", name: "大安店" } } },
    ] as never);
    vi.mocked(sendLineFlexToGroup).mockRejectedValueOnce(
      new Error("LINE API 錯誤 (429): You have reached your monthly limit.")
    );

    const res = await runSendLineReminder({ trigger_source: "github" });
    const json = await res.json();

    expect(json.ok).toBe(false);
    expect(json.result).toBe("error");
    expect(json.delivery_certainty).toBe("rejected_by_line");
    expect(json.reminder_evidence.error_class).toBe("line_http_429");
    expect(json.reminder_evidence.safe_error_summary).toContain("staff:provider_send:");
    expect(json.reminder_evidence.safe_error_summary).toContain("429");
  });

  it("reports pre_send_error and not_attempted instead of rejected_by_line when ledger claim throws", async () => {
    vi.setSystemTime(new Date("2026-09-04T13:15:00.000Z"));
    vi.mocked(fetchBranches).mockResolvedValue([
      { id: "b1", name: "大安店", line_group_id: "G123" },
    ] as never);
    vi.mocked(fetchReservationsForReminder).mockResolvedValue([
      { id: "r1", start_time: "2026-09-05T02:00:00Z", room: { name: "A", branch_id: "b1", branch: { id: "b1", name: "大安店" } } },
    ] as never);
    vi.mocked(claimLineReminderDelivery).mockRejectedValueOnce(new Error("supabase rpc timeout"));

    const res = await runSendLineReminder({ trigger_source: "github" });
    const json = await res.json();

    expect(json.ok).toBe(false);
    expect(json.result).toBe("error");
    expect(json.delivery_certainty).toBe("not_attempted");
    expect(json.reminder_evidence.delivery_certainty).toBe("not_attempted");
    expect(json.reminder_evidence.error_class).toBe("pre_send_error");
    expect(json.reminder_evidence.safe_error_summary).toContain("staff:pre_send: supabase rpc timeout");
  });

  it("reports post_accept_error and delivery_unknown when DB update throws after LINE accepts", async () => {
    vi.setSystemTime(new Date("2026-09-04T13:15:00.000Z"));
    vi.mocked(fetchBranches).mockResolvedValue([
      { id: "b1", name: "大安店", line_group_id: "G123" },
    ] as never);
    vi.mocked(fetchReservationsForReminder).mockResolvedValue([
      { id: "r1", start_time: "2026-09-05T02:00:00Z", room: { name: "A", branch_id: "b1", branch: { id: "b1", name: "大安店" } } },
    ] as never);
    vi.mocked(updateReservationAdmin).mockRejectedValueOnce(new Error("db write timeout"));

    const res = await runSendLineReminder({ trigger_source: "github" });
    const json = await res.json();

    expect(json.ok).toBe(false);
    expect(json.accepted_count).toBe(1);
    expect(json.delivery_certainty).toBe("delivery_unknown");
    expect(json.reminder_evidence.delivery_certainty).toBe("delivery_unknown");
    expect(json.reminder_evidence.error_class).toBe("post_accept_error");
    expect(json.reminder_evidence.safe_error_summary).toContain("staff:post_accept: db write timeout");
  });

  it("preserves plain-object PostgREST error messages in safe_error_summary", async () => {
    vi.setSystemTime(new Date("2026-09-04T13:15:00.000Z"));
    vi.mocked(fetchBranches).mockResolvedValue([
      { id: "b1", name: "大安店", line_group_id: "G123" },
    ] as never);
    vi.mocked(fetchReservationsForReminder).mockResolvedValue([
      { id: "r1", start_time: "2026-09-05T02:00:00Z", room: { name: "A", branch_id: "b1", branch: { id: "b1", name: "大安店" } } },
    ] as never);
    vi.mocked(claimLineReminderDelivery).mockRejectedValueOnce({
      code: "42P01",
      message: "relation line_reminder_deliveries does not exist",
    });

    const res = await runSendLineReminder({ trigger_source: "github" });
    const json = await res.json();

    expect(json.ok).toBe(false);
    expect(json.delivery_certainty).toBe("not_attempted");
    expect(json.reminder_evidence.error_class).toBe("pre_send_error");
    expect(json.reminder_evidence.safe_error_summary).toContain("relation line_reminder_deliveries does not exist [42P01]");
    expect(json.reminder_evidence.safe_error_summary).not.toContain("[object Object]");
  });
});
