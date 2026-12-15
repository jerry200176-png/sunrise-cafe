/**
 * Phase 0 returning-guest measurement & NASLD 5-segment breakdown (#600).
 * Pure aggregate calculation only: never returns phone numbers, customer names, or LINE user IDs.
 */

export type GuestHistoryRow = {
  status: string;
  phone?: string | null;
  line_user_id?: string | null;
  start_time: string;
  total_price?: number | null;
  is_deposit_paid?: boolean | null;
};

export type ReturningWindowSummary = {
  window_days: number;
  total_reservations: number;
  attended_reservations: number;
  unique_guests: number;
  returning_guests: number;
  returning_rate: number | null;
  avg_visits_per_guest: number | null;
  median_revisit_days: number | null;
  cancel_rate: number | null;
  no_show_rate: number | null;
  deposit_rate: number | null;
  avg_ticket: number | null;
};

export type NasldSegments = {
  revisit_cycle_days: number;
  revisit_cycle_fallback: boolean;
  new: number;
  active: number;
  sleeping: number;
  churning: number;
  lost: number;
};

export type ReturningGuestReport = {
  window_90d: ReturningWindowSummary;
  window_180d: ReturningWindowSummary;
  nasld: NasldSegments;
};

const DAY_MS = 86_400_000;
const DEFAULT_CYCLE_DAYS = 30;
const CANCELLED = new Set(["cancelled", "rejected"]);
const EXCLUDED_FROM_ATTENDED = new Set(["cancelled", "rejected", "no_show"]);

function normalizeGuestKey(row: GuestHistoryRow): string | null {
  const digits = String(row.phone ?? "").replace(/\D+/g, "");
  if (digits.length >= 7) return `p:${digits}`;
  const line = String(row.line_user_id ?? "").trim();
  if (line !== "") return `l:${line}`;
  return null;
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function median(sortedAsc: number[]): number | null {
  if (sortedAsc.length === 0) return null;
  const mid = Math.floor(sortedAsc.length / 2);
  if (sortedAsc.length % 2 === 1) return sortedAsc[mid];
  return (sortedAsc[mid - 1] + sortedAsc[mid]) / 2;
}

function summarizeWindow(rows: GuestHistoryRow[], windowDays: number, nowMs: number): ReturningWindowSummary {
  const cutoff = nowMs - windowDays * DAY_MS;
  const inWindow = rows.filter((r) => {
    const t = Date.parse(r.start_time);
    return Number.isFinite(t) && t >= cutoff && t <= nowMs;
  });

  const total = inWindow.length;
  const cancelled = inWindow.filter((r) => CANCELLED.has(r.status)).length;
  const noShow = inWindow.filter((r) => r.status === "no_show").length;
  const live = inWindow.filter((r) => !CANCELLED.has(r.status));
  const depositPaid = live.filter((r) => Boolean(r.is_deposit_paid)).length;

  const attended = inWindow.filter((r) => !EXCLUDED_FROM_ATTENDED.has(r.status));
  const visitsByGuest = new Map<string, number[]>();
  let ticketSum = 0;
  let ticketCount = 0;

  for (const row of attended) {
    const key = normalizeGuestKey(row);
    const t = Date.parse(row.start_time);
    if (key) {
      const list = visitsByGuest.get(key) ?? [];
      list.push(t);
      visitsByGuest.set(key, list);
    }
    const price = Number(row.total_price);
    if (Number.isFinite(price) && price > 0) {
      ticketSum += price;
      ticketCount += 1;
    }
  }

  let returningGuests = 0;
  const gaps: number[] = [];
  for (const times of visitsByGuest.values()) {
    times.sort((a, b) => a - b);
    if (times.length >= 2) returningGuests += 1;
    for (let i = 1; i < times.length; i += 1) {
      const gapDays = (times[i] - times[i - 1]) / DAY_MS;
      if (gapDays > 0) gaps.push(gapDays);
    }
  }
  gaps.sort((a, b) => a - b);
  const medGap = median(gaps);
  const uniqueGuests = visitsByGuest.size;

  return {
    window_days: windowDays,
    total_reservations: total,
    attended_reservations: attended.length,
    unique_guests: uniqueGuests,
    returning_guests: returningGuests,
    returning_rate: uniqueGuests > 0 ? round3(returningGuests / uniqueGuests) : null,
    avg_visits_per_guest: uniqueGuests > 0 ? Math.round((attended.length / uniqueGuests) * 100) / 100 : null,
    median_revisit_days: medGap !== null ? Math.round(medGap * 10) / 10 : null,
    cancel_rate: total > 0 ? round3(cancelled / total) : null,
    no_show_rate: total > 0 ? round3(noShow / total) : null,
    deposit_rate: live.length > 0 ? round3(depositPaid / live.length) : null,
    avg_ticket: ticketCount > 0 ? Math.round(ticketSum / ticketCount) : null,
  };
}

function summarizeNasld(rows: GuestHistoryRow[], nowMs: number): NasldSegments {
  const visitsByGuest = new Map<string, number[]>();
  for (const row of rows) {
    if (EXCLUDED_FROM_ATTENDED.has(row.status)) continue;
    const t = Date.parse(row.start_time);
    if (!Number.isFinite(t) || t > nowMs) continue;
    const key = normalizeGuestKey(row);
    if (!key) continue;
    const list = visitsByGuest.get(key) ?? [];
    list.push(t);
    visitsByGuest.set(key, list);
  }

  const allGaps: number[] = [];
  for (const times of visitsByGuest.values()) {
    times.sort((a, b) => a - b);
    for (let i = 1; i < times.length; i += 1) {
      const d = (times[i] - times[i - 1]) / DAY_MS;
      if (d > 0) allGaps.push(d);
    }
  }
  allGaps.sort((a, b) => a - b);
  const med = median(allGaps);
  const fallback = med === null || med < 1;
  const cycleDays = fallback ? DEFAULT_CYCLE_DAYS : Math.round(med * 10) / 10;

  const recentCut = nowMs - cycleDays * 3 * DAY_MS;
  const midCut = nowMs - cycleDays * 6 * DAY_MS;

  const counts: NasldSegments = {
    revisit_cycle_days: cycleDays,
    revisit_cycle_fallback: fallback,
    new: 0,
    active: 0,
    sleeping: 0,
    churning: 0,
    lost: 0,
  };

  for (const times of visitsByGuest.values()) {
    const inRecent = times.filter((t) => t >= recentCut).length;
    const beforeRecent = times.filter((t) => t < recentCut).length;
    const inMid = times.filter((t) => t >= midCut && t < recentCut).length;

    if (inRecent >= 2 || (inRecent === 1 && beforeRecent > 0)) {
      counts.active += 1;
    } else if (inRecent === 1 && beforeRecent === 0) {
      counts.new += 1;
    } else if (inMid >= 2) {
      counts.sleeping += 1;
    } else if (inMid === 1) {
      counts.churning += 1;
    } else if (beforeRecent > 0) {
      counts.lost += 1;
    }
  }

  return counts;
}

export function summarizeReturningGuests(
  rows: GuestHistoryRow[],
  now: Date = new Date()
): ReturningGuestReport {
  const nowMs = now.getTime();
  return {
    window_90d: summarizeWindow(rows, 90, nowMs),
    window_180d: summarizeWindow(rows, 180, nowMs),
    nasld: summarizeNasld(rows, nowMs),
  };
}
