import { describe, expect, it } from "vitest";
import { summarizeReturningGuests, type GuestHistoryRow } from "./returning-guest-metrics";

const NOW = new Date("2026-12-15T12:00:00+08:00");
const daysAgo = (d: number) => new Date(NOW.getTime() - d * 86_400_000).toISOString();

describe("summarizeReturningGuests (#600 Phase 0)", () => {
  it("computes 90d/180d returning rates, median revisit cycle, NASLD segments, and leaks zero PII", () => {
    const rows: GuestHistoryRow[] = [
      // Active returning guest (phone normalized across dashes/spaces): visited 20d ago & 10d ago (gap = 10d)
      { status: "completed", phone: "0912-345-678", start_time: daysAgo(20), total_price: 1200, is_deposit_paid: true },
      { status: "confirmed", phone: "0912 345 678", start_time: daysAgo(10), total_price: 1600, is_deposit_paid: true },
      // Active returning guest via LINE only (no phone): visited 35d ago & 5d ago (gap = 30d)
      { status: "completed", phone: null, line_user_id: "U_LINE_SECRET_1", start_time: daysAgo(35), total_price: 1000, is_deposit_paid: true },
      { status: "completed", phone: null, line_user_id: "U_LINE_SECRET_1", start_time: daysAgo(5), total_price: 1000, is_deposit_paid: true },
      // New guest: 1 visit 12d ago (within 3x 20d = 60d)
      { status: "completed", phone: "0988111222", start_time: daysAgo(12), total_price: 800, is_deposit_paid: false },
      // Sleeping guest: 0 visits in last 60d, 2 visits in 60-120d (gap = 20d -> median of [10, 20, 30] = 20d!)
      { status: "completed", phone: "0977333444", start_time: daysAgo(100), total_price: 900, is_deposit_paid: true },
      { status: "completed", phone: "0977333444", start_time: daysAgo(80), total_price: 900, is_deposit_paid: true },
      // Churning guest: 0 visits in last 60d, 1 visit in 60-120d
      { status: "completed", phone: "0966555666", start_time: daysAgo(95), total_price: 700, is_deposit_paid: true },
      // Lost guest: last visit > 120d ago (150d ago)
      { status: "completed", phone: "0955777888", start_time: daysAgo(150), total_price: 600, is_deposit_paid: true },
      // Cancelled & no-show rows (excluded from attended visits, counted in cancel/no-show rates)
      { status: "cancelled", phone: "0911000999", start_time: daysAgo(8), total_price: 1500, is_deposit_paid: false },
      { status: "no_show", phone: "0911000888", start_time: daysAgo(7), total_price: 1500, is_deposit_paid: true },
      // Future reservation (excluded from past window)
      { status: "confirmed", phone: "0911000777", start_time: daysAgo(-3), total_price: 2000, is_deposit_paid: true },
    ];

    const report = summarizeReturningGuests(rows, NOW);

    // 180d window: 11 past reservations (excluding future), 9 attended, 6 unique guests, 3 returning (0912, U_LINE, 0977)
    expect(report.window_180d.total_reservations).toBe(11);
    expect(report.window_180d.attended_reservations).toBe(9);
    expect(report.window_180d.unique_guests).toBe(6);
    expect(report.window_180d.returning_guests).toBe(3);
    expect(report.window_180d.returning_rate).toBe(0.5);
    expect(report.window_180d.median_revisit_days).toBe(20);
    expect(report.window_180d.cancel_rate).toBe(Math.round((1 / 11) * 1000) / 1000);
    expect(report.window_180d.no_show_rate).toBe(Math.round((1 / 11) * 1000) / 1000);

    // 90d window: includes 0912 (2), U_LINE (2), 0988 (1), 0977 (1 at 80d), plus 1 cancelled + 1 no_show
    expect(report.window_90d.unique_guests).toBe(4);
    expect(report.window_90d.returning_guests).toBe(2);
    expect(report.window_90d.returning_rate).toBe(0.5);

    // NASLD with 20d median cycle -> 3x = 60d, 6x = 120d
    expect(report.nasld).toEqual({
      revisit_cycle_days: 20,
      revisit_cycle_fallback: false,
      new: 1,
      active: 2,
      sleeping: 1,
      churning: 1,
      lost: 1,
    });

    // Strict PII non-leakage check
    const serialized = JSON.stringify(report);
    for (const secret of ["0912", "345", "678", "U_LINE_SECRET_1", "0988111222", "0955777888"]) {
      expect(serialized).not.toContain(secret);
    }
  });

  it("handles empty history with safe nulls and 30d fallback cycle", () => {
    const report = summarizeReturningGuests([], NOW);
    expect(report.window_90d.unique_guests).toBe(0);
    expect(report.window_90d.returning_rate).toBeNull();
    expect(report.nasld.revisit_cycle_days).toBe(30);
    expect(report.nasld.revisit_cycle_fallback).toBe(true);
  });
});
