import { describe, expect, it, vi } from "vitest";
import { createClient } from "@supabase/supabase-js";
import {
  fetchTodayOpsBundle,
  filterPaymentReviewsForBranch,
  isWithinTaipeiDay,
  taipeiDateKey,
  taipeiDayWindow,
} from "./admin-today";
import type { PendingPaymentEvent } from "./payment-events-admin";

vi.mock("@supabase/supabase-js", () => ({ createClient: vi.fn() }));

describe("taipeiDayWindow", () => {
  it("bounds are +08:00 midnight and +24h", () => {
    const w = taipeiDayWindow("2026-07-15");
    expect(w.startIso).toBe("2026-07-14T16:00:00.000Z");
    expect(w.endIso).toBe("2026-07-15T16:00:00.000Z");
    expect(w.endMs - w.startMs).toBe(24 * 3600_000);
  });

  it("rejects invalid date", () => {
    expect(() => taipeiDayWindow("07/15/2026")).toThrow(/invalid date/);
  });
});

describe("isWithinTaipeiDay", () => {
  it("includes start of day, excludes next midnight", () => {
    expect(isWithinTaipeiDay("2026-07-14T16:00:00.000Z", "2026-07-15")).toBe(true);
    expect(isWithinTaipeiDay("2026-07-15T15:59:59.000Z", "2026-07-15")).toBe(true);
    expect(isWithinTaipeiDay("2026-07-15T16:00:00.000Z", "2026-07-15")).toBe(false);
  });
});

describe("filterPaymentReviewsForBranch", () => {
  const mk = (id: string, reservation_id: string): PendingPaymentEvent => ({
    id,
    reservation_id,
    source: "line_image",
    status: "pending_review",
    raw_payload: null,
    created_at: new Date().toISOString(),
    booking_code: "X",
    customer_name: "A",
    phone: "09",
    start_time: new Date().toISOString(),
    end_time: new Date().toISOString(),
    total_price: 100,
    is_deposit_paid: false,
    deposit_amount: 50,
  });

  it("keeps only matching reservation ids", () => {
    const reviews = [mk("1", "r1"), mk("2", "r2"), mk("3", "r9")];
    const filtered = filterPaymentReviewsForBranch(reviews, new Set(["r1", "r9"]));
    expect(filtered.map((r) => r.id)).toEqual(["1", "3"]);
  });
});

describe("taipeiDateKey", () => {
  it("returns YYYY-MM-DD", () => {
    expect(taipeiDateKey(new Date("2026-07-15T02:00:00.000Z"))).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});
vi.mock("@/lib/admin-dashboard-data", () => ({
  fetchDashboardBundle: async () => ({ timeline: { rooms: [{ roomId: "r1", roomName: "Test" }] } }),
}));
vi.mock("@/lib/payment-events-admin", () => ({
  isPaymentEventsTableReady: async () => { throw Error("payment unavailable"); },
}));

it("queries only active reservations and still reports both partial errors (#685)", async () => {
  const query = {
    select: vi.fn().mockReturnThis(), in: vi.fn().mockReturnThis(), gte: vi.fn().mockReturnThis(),
    lt: vi.fn().mockReturnThis(), not: vi.fn().mockReturnThis(),
    order: async () => ({ data: null, error: Error("timeline unavailable") }),
  };
  const from = vi.fn(() => query);
  vi.mocked(createClient).mockReturnValue({ from } as unknown as ReturnType<typeof createClient>);
  const result = await fetchTodayOpsBundle("branch-test", "2026-12-27");
  expect(from.mock.calls).toEqual([["reservations"]]);
  expect(result.partial_errors.map((error) => error.source)).toEqual(["timeline", "payment_events"]);
  expect(result).not.toHaveProperty("waitlist");
  expect(result.summary).not.toHaveProperty("waitlist_open");
  expect(result.task_hops).not.toHaveProperty("call_waitlist");
});

it("returns party size and trimmed notes for today's reservations (#723)", async () => {
  const rows = [
    { id: "a", booking_code: null, customer_name: "x", phone: "0", room_id: "r1", start_time: "2026-12-27T06:00:00Z",
      end_time: "2026-12-27T08:00:00Z", status: "confirmed", is_deposit_paid: true, guest_confirmed_at: null,
      guest_count: 6, notes: "  慶生  ", created_at: "2026-12-20T00:00:00Z" },
    { id: "b", booking_code: null, customer_name: "y", phone: "0", room_id: "r1", start_time: "2026-12-27T09:00:00Z",
      end_time: "2026-12-27T10:00:00Z", status: "confirmed", is_deposit_paid: true, guest_confirmed_at: null,
      guest_count: null, notes: "   ", created_at: "2026-12-20T00:00:00Z" },
  ];
  const query = {
    select: vi.fn().mockReturnThis(), in: vi.fn().mockReturnThis(), gte: vi.fn().mockReturnThis(),
    lt: vi.fn().mockReturnThis(), not: vi.fn().mockReturnThis(),
    order: async () => ({ data: rows, error: null }),
  };
  vi.mocked(createClient).mockReturnValue({ from: vi.fn(() => query) } as unknown as ReturnType<typeof createClient>);
  const result = await fetchTodayOpsBundle("branch-test", "2026-12-27");
  expect(String(query.select.mock.calls[0][0])).toContain("notes");
  expect(result.upcoming.map((u) => [u.guest_count, u.notes])).toEqual([[6, "慶生"], [null, null]]);
});
