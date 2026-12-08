import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase-admin", () => ({ supabaseAdmin: vi.fn() }));
vi.mock("@/lib/payment-events-admin", () => ({ fetchPendingPaymentCountsByReservation: vi.fn() }));
vi.mock("@/lib/reservation-preorder", () => ({ fetchPreorderSummaries: vi.fn() }));

import {
  ACTIVE_BATCH,
  ACTIVE_CAP,
  combineOr,
  cursorExpression,
  decodeCursor,
  encodeCursor,
  enrichReservationRows,
  fetchPhoneVisitCounts,
  fetchReservationsOverlapping,
  historyRangeStartIso,
  listReservationsForAdmin,
  parseReservationListParams,
  sanitizeSearch,
  searchExpression,
  SCOPE_REQUIRED_MESSAGE,
  type EnrichDeps,
  type ReservationListParams,
} from "./reservation-list-query";

type Call = [string, ...unknown[]];
interface Query {
  table: string;
  calls: Call[];
}
type Resolver = (q: Query) => { data?: unknown[]; error?: unknown; count?: number | null };

/** 最小的 supabase-js query builder 替身：記錄每個呼叫，await 時交給 resolver 決定結果。 */
function fakeDb(resolve: Resolver) {
  const queries: Query[] = [];
  const db = {
    from(table: string) {
      const q: Query = { table, calls: [] };
      queries.push(q);
      const builder: Record<string, unknown> = {};
      for (const m of ["select", "eq", "neq", "in", "not", "or", "gte", "lt", "gt", "order", "limit", "range"]) {
        builder[m] = (...args: unknown[]) => {
          q.calls.push([m, ...args]);
          return builder;
        };
      }
      builder.then = (ok: (v: unknown) => void) => {
        const r = resolve(q);
        ok({ data: r.error ? null : r.data ?? [], error: r.error ?? null, count: r.count ?? null });
      };
      return builder;
    },
  };
  return { db: db as never, queries };
}

const has = (q: Query, ...call: unknown[]) =>
  q.calls.some((c) => JSON.stringify(c) === JSON.stringify(call));
const callOf = (q: Query, name: string) => q.calls.find((c) => c[0] === name);

const noEnrich: EnrichDeps = {
  pendingCounts: async () => new Map(),
  preorders: async () => new Map(),
  autoCancelled: async () => new Set(),
  visitCounts: async () => new Map(),
};

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const res = (n: number, status: string, start: string) => ({ id: uuid(n), status, start_time: start, phone: `09${n}` });

function params(over: Partial<ReservationListParams> = {}): ReservationListParams {
  return { branchId: "b1", scope: "history", range: "30d", status: "all", q: "", cursor: null, limit: 50, id: null, ...over };
}

const rooms = [{ id: "r1", name: "A 包廂" }, { id: "r2", name: "大包廂" }];
const legacySelect = "*,room_with_branch:rooms(id,name,branch:branches(name))";
const v2Select = "id,room_id,customer_name,phone,start_time,end_time,status,total_price,created_at,"
  + "guest_count,notes,booking_code,is_notified,is_deposit_paid,deposit_payment_note,deposit_paid_on,"
  + "deposit_last_five,deposit_approved_notified_at,guest_confirmed_at,line_user_id,room_with_branch:rooms(id,name,branch:branches(name))";

describe("parseReservationListParams", () => {
  it("requires a scope (old clients get a reload hint) and defaults history to 30 days × 50 rows", () => {
    expect(parseReservationListParams(new URLSearchParams("branchId=b1"))).toEqual({ ok: false, error: SCOPE_REQUIRED_MESSAGE });
    const ok = parseReservationListParams(new URLSearchParams("branchId=b1&scope=history"));
    expect(ok).toMatchObject({ ok: true, params: { range: "30d", status: "all", limit: 50, cursor: null, q: "" } });
  });

  it("opts into the narrowed list only for the explicit v2 request", () => {
    const legacy = parseReservationListParams(new URLSearchParams("branchId=b1&scope=active"));
    const modern = parseReservationListParams(new URLSearchParams("branchId=b1&scope=active&list_contract=v2"));
    expect(legacy.ok && legacy.params.listContract).toBeUndefined();
    expect(modern.ok && modern.params.listContract).toBe("v2");
  });

  it("clamps the page size and rejects bad cursors, ranges and ids", () => {
    const big = parseReservationListParams(new URLSearchParams("branchId=b1&scope=history&limit=99999"));
    expect(big.ok && big.params.limit).toBe(200);
    expect(parseReservationListParams(new URLSearchParams("branchId=b1&scope=history&cursor=nope")).ok).toBe(false);
    expect(parseReservationListParams(new URLSearchParams("branchId=b1&scope=history&range=1y")).ok).toBe(false);
    expect(parseReservationListParams(new URLSearchParams("branchId=b1&scope=history&id=x")).ok).toBe(false);
  });

  it("round-trips the keyset cursor, keeping microseconds", () => {
    const c = encodeCursor({ start_time: "2026-10-20T06:00:00+00:00", id: uuid(1) });
    expect(decodeCursor(c)).toEqual({ t: "2026-10-20T06:00:00+00:00", id: uuid(1) });
    const micro = encodeCursor({ start_time: "2026-10-20T06:00:00.123456+00:00", id: uuid(2) });
    expect(decodeCursor(micro)?.t).toBe("2026-10-20T06:00:00.123456+00:00");
    expect(decodeCursor(encodeCursor({ start_time: "2026-10-20T06:00:00Z", id: uuid(3) }))?.t).toBe("2026-10-20T06:00:00Z");
  });

  it("rejects a cursor whose timestamp would inject PostgREST syntax (400)", () => {
    const forge = (t: string) => Buffer.from(JSON.stringify({ t, id: uuid(1) })).toString("base64url");
    const malicious = [
      '2026-10-20T06:00:00Z",id.neq.x',
      "2026-10-20T06:00:00Z),or(status.eq.completed",
      "2026-10-20",
      "Tue, 20 Oct 2026 06:00:00 GMT",
      "2026-10-20 06:00:00+00:00",
      "2026-10-20T06:00:00.1234567+00:00",
    ];
    for (const t of malicious) {
      expect(decodeCursor(forge(t))).toBeNull();
      const parsed = parseReservationListParams(new URLSearchParams(`branchId=b1&scope=history&cursor=${forge(t)}`));
      expect(parsed).toEqual({ ok: false, error: "cursor 不正確，請重新整理" });
    }
  });
});

describe("query building", () => {
  it("strips PostgREST syntax and wildcards from search text", () => {
    expect(sanitizeSearch(" 王 小明,(x)*%:.\"' ")).toBe("王小明x");
  });

  it("escapes the LIKE single-character wildcard `_` and quotes the pattern", () => {
    expect(searchExpression("a_b", [])).toBe(
      'customer_name.ilike."*a\\\\_b*",phone.ilike."*a\\\\_b*",booking_code.ilike."*a\\\\_b*",notes.ilike."*a\\\\_b*"'
    );
    expect(searchExpression("", [])).toBeNull();
  });

  it("starts the 30-day window at Taipei midnight", () => {
    // 2026-10-21 01:00 台北 = 2026-10-20T17:00Z
    expect(historyRangeStartIso("30d", new Date("2026-10-20T17:00:00Z"))).toBe("2026-09-20T16:00:00.000Z");
    expect(historyRangeStartIso("all")).toBeNull();
  });

  it("combines search and cursor into one or-filter so both must hold", () => {
    const cursor = cursorExpression({ t: "2026-10-20T06:00:00+00:00", id: uuid(1) }, "desc");
    expect(cursor).toBe(`start_time.lt."2026-10-20T06:00:00+00:00",and(start_time.eq."2026-10-20T06:00:00+00:00",id.lt.${uuid(1)})`);
    expect(combineOr(["a.eq.1,b.eq.2", cursor])).toBe(`and(or(a.eq.1,b.eq.2),or(${cursor}))`);
    expect(combineOr([null, "x.eq.1"])).toBe("x.eq.1");
  });
});

describe("listReservationsForAdmin", () => {
  it("history: terminal statuses, last 30 days, newest first, one extra row to detect the next page", async () => {
    const rows = Array.from({ length: 51 }, (_, i) => res(i + 1, "completed", `2026-10-${String(20 - Math.floor(i / 3)).padStart(2, "0")}T06:00:00+00:00`));
    const { db, queries } = fakeDb((q) => (q.table === "rooms" ? { data: rooms } : { data: rows, count: 120 }));
    const out = await listReservationsForAdmin(params(), { db, now: new Date("2026-10-21T04:00:00Z"), enrichDeps: noEnrich });
    const main = queries.find((q) => q.table === "reservations")!;
    expect(has(main, "in", "room_id", ["r1", "r2"])).toBe(true);
    expect(has(main, "in", "status", ["completed", "cancelled", "no_show"])).toBe(true);
    expect(has(main, "gte", "start_time", "2026-09-20T16:00:00.000Z")).toBe(true);
    expect(has(main, "order", "start_time", { ascending: false })).toBe(true);
    expect(has(main, "limit", 51)).toBe(true);
    expect(callOf(main, "select")?.[1]).toBe(legacySelect);
    expect(callOf(main, "select")?.[2]).toEqual({ count: "exact" });
    expect(out.items).toHaveLength(50);
    expect(out.total).toBe(120);
    expect(decodeCursor(out.nextCursor!)).toEqual({ t: rows[49].start_time, id: rows[49].id });
  });

  it("history: no next page and no total after the first page", async () => {
    const { db, queries } = fakeDb((q) => (q.table === "rooms" ? { data: rooms } : { data: [res(1, "cancelled", "2026-10-01T06:00:00+00:00")], count: 1 }));
    const cursor = { t: "2026-10-05T06:00:00+00:00", id: uuid(9) };
    const out = await listReservationsForAdmin(params({ cursor, q: "大包廂", range: "all", listContract: "v2" }), { db, enrichDeps: noEnrich });
    const main = queries.find((q) => q.table === "reservations")!;
    expect(callOf(main, "select")).toEqual(["select", v2Select, { count: "exact" }]);
    expect(callOf(main, "gte")).toBeUndefined();
    const or = String(callOf(main, "or")?.[1]);
    expect(or.startsWith('and(or(customer_name.ilike."*大包廂*"')).toBe(true);
    expect(or).toContain("room_id.in.(r2)");
    expect(or).toContain(`id.lt.${uuid(9)}`);
    expect(out.nextCursor).toBeNull();
    expect(out.total).toBeNull();
  });

  // 2026-10-21 12:00 台北；今天起點 = 2026-10-20T16:00:00.000Z
  const NOW = new Date("2026-10-21T04:00:00Z");
  const TODAY_START = "2026-10-20T16:00:00.000Z";
  const upcomingRows = (n: number, from = 1) =>
    Array.from({ length: n }, (_, i) => res(from + i, "confirmed", new Date(Date.parse("2026-10-22T00:00:00Z") + (from + i) * 60000).toISOString()));
  const pastRows = (n: number, from = 1) =>
    Array.from({ length: n }, (_, i) => res(from + i, "confirmed", new Date(Date.parse("2026-10-19T00:00:00Z") - (from + i) * 60000).toISOString()));
  /** 依 limit 與 gte／lt 從兩組資料切出該批，模擬 keyset 分頁。 */
  function activeDb(upcoming: ReturnType<typeof res>[], past: ReturnType<typeof res>[]) {
    const served = { gte: 0, lt: 0 };
    return fakeDb((q) => {
      if (q.table === "rooms") return { data: rooms };
      const side = callOf(q, "gte") ? "gte" : "lt";
      const src = side === "gte" ? upcoming : past;
      const limit = callOf(q, "limit")?.[1] as number;
      const data = src.slice(served[side], served[side] + limit);
      served[side] += data.length;
      return { data };
    });
  }

  it("active: every unfinished booking regardless of date, upcoming first then recent past, oldest first overall", async () => {
    const up = upcomingRows(ACTIVE_BATCH + 1);
    const past = pastRows(3, 5000);
    const { db, queries } = activeDb(up, past);
    const out = await listReservationsForAdmin(params({ scope: "active", listContract: "v2" }), { db, now: NOW, enrichDeps: noEnrich });
    const reads = queries.filter((q) => q.table === "reservations");
    expect(reads).toHaveLength(3);
    expect(reads.map((query) => callOf(query, "select")?.[1])).toEqual([v2Select, v2Select, v2Select]);
    expect(has(reads[0], "not", "status", "in", "(completed,cancelled,no_show)")).toBe(true);
    expect(has(reads[0], "gte", "start_time", TODAY_START)).toBe(true);
    expect(has(reads[0], "order", "start_time", { ascending: true })).toBe(true);
    expect(String(callOf(reads[1], "or")?.[1])).toContain(`id.gt.${up[ACTIVE_BATCH - 1].id}`);
    expect(has(reads[2], "lt", "start_time", TODAY_START)).toBe(true);
    expect(has(reads[2], "order", "start_time", { ascending: false })).toBe(true);
    expect(out.items).toHaveLength(ACTIVE_BATCH + 4);
    // 舊到新：過期的在前，最舊的過期列排第一，即將到來的在後
    expect(out.items[0].id).toBe(past[2].id);
    expect(out.items[3].id).toBe(up[0].id);
    expect(out.warnings).toEqual([]);
  });

  it("active: exactly the cap is not reported as truncated", async () => {
    const { db } = activeDb(upcomingRows(ACTIVE_CAP - 10), pastRows(10, 9000));
    const out = await listReservationsForAdmin(params({ scope: "active" }), { db, now: NOW, enrichDeps: noEnrich });
    expect(out.items).toHaveLength(ACTIVE_CAP);
    expect(out.warnings).toEqual([]);
  });

  it("active: past the cap keeps every upcoming booking and trims the oldest past rows", async () => {
    const up = upcomingRows(ACTIVE_CAP - 5);
    const past = pastRows(20, 9000); // past[0] 最近，past[19] 最舊
    const { db } = activeDb(up, past);
    const out = await listReservationsForAdmin(params({ scope: "active" }), { db, now: NOW, enrichDeps: noEnrich });
    expect(out.items).toHaveLength(ACTIVE_CAP);
    const ids = new Set(out.items.map((r) => r.id));
    expect(up.every((r) => ids.has(r.id))).toBe(true);
    expect(past.slice(0, 5).every((r) => ids.has(r.id))).toBe(true);
    expect(ids.has(past[5].id)).toBe(false);
    expect(out.warnings).toHaveLength(1);
    expect(out.warnings[0]).toContain("優先顯示今天以後");
  });

  it("active: more upcoming than the cap keeps the nearest upcoming ones", async () => {
    const up = upcomingRows(ACTIVE_CAP + 3);
    const { db } = activeDb(up, pastRows(4, 9000));
    const out = await listReservationsForAdmin(params({ scope: "active" }), { db, now: NOW, enrichDeps: noEnrich });
    expect(out.items).toHaveLength(ACTIVE_CAP);
    expect(out.items[0].id).toBe(up[0].id);
    expect(out.items[ACTIVE_CAP - 1].id).toBe(up[ACTIVE_CAP - 1].id);
    expect(out.warnings).toHaveLength(1);
  });

  it("auto-cancelled filter: candidate ids are queried in chunks of 100 and paged in memory", async () => {
    const candidates = Array.from({ length: 230 }, (_, i) => uuid(i + 1));
    const { db, queries } = fakeDb((q) => {
      if (q.table === "rooms") return { data: rooms };
      if (q.table === "line_reminder_deliveries") return { data: candidates.map((id) => ({ reservation_id: id })) };
      if (q.table === "ops_events") return { data: [] };
      const ids = (callOf(q, "in") && q.calls.filter((c) => c[0] === "in" && c[1] === "id")[0]?.[2]) as string[];
      return { data: ids.slice(0, 2).map((id, i) => ({ id, status: "cancelled", start_time: `2026-10-0${i + 1}T06:00:00+00:00` })) };
    });
    const out = await listReservationsForAdmin(params({ status: "auto_cancelled", limit: 4, listContract: "v2" }), { db, enrichDeps: noEnrich });
    const reads = queries.filter((q) => q.table === "reservations");
    expect(reads).toHaveLength(3);
    for (const r of reads) {
      expect(callOf(r, "select")?.[1]).toBe(v2Select);
      expect(has(r, "eq", "status", "cancelled")).toBe(true);
      expect((r.calls.find((c) => c[0] === "in" && c[1] === "id")?.[2] as string[]).length).toBeLessThanOrEqual(100);
    }
    expect(out.total).toBe(6);
    expect(out.items).toHaveLength(4);
    expect(out.items.every((r) => r.deposit_auto_cancelled === true)).toBe(true);
    expect(out.items[0].start_time >= out.items[1].start_time).toBe(true);
    expect(out.nextCursor).not.toBeNull();
  });

  it("single id lookup stays inside the branch's rooms", async () => {
    const { db, queries } = fakeDb((q) => (q.table === "rooms" ? { data: rooms } : { data: [res(1, "completed", "2025-01-01T06:00:00+00:00")] }));
    const out = await listReservationsForAdmin(params({ id: uuid(1) }), { db, enrichDeps: noEnrich });
    const read = queries.find((q) => q.table === "reservations")!;
    expect(has(read, "in", "room_id", ["r1", "r2"])).toBe(true);
    expect(has(read, "eq", "id", uuid(1))).toBe(true);
    expect(out.items).toHaveLength(1);
  });

  it("returns the fields used by the list and payment dialog without database bookkeeping", async () => {
    const row = {
      ...res(1, "confirmed", "2026-10-01T06:00:00+00:00"),
      room_id: "r1", customer_name: "測試客人", end_time: "2026-10-01T08:00:00+00:00",
      total_price: 500, guest_count: 2, notes: null, booking_code: "ABC123", created_at: "2026-09-01T00:00:00Z",
      is_notified: true, is_deposit_paid: true, deposit_paid_on: "2026-09-02", deposit_last_five: "12345",
      deposit_payment_note: "測試", deposit_approved_notified_at: "2026-09-03T00:00:00Z", guest_confirmed_at: null,
      deposit_approved_retry_key: "internal", future_internal_column: "future", line_user_id: "line-id",
      room_with_branch: { id: "r1", name: "A 包廂", internal: "hidden", branch: { name: "大安", internal: "hidden" } },
    };
    const { db, queries } = fakeDb((q) => (q.table === "rooms" ? { data: rooms } : { data: [row] }));
    const enrichDeps: EnrichDeps = {
      ...noEnrich,
      pendingCounts: async () => new Map([[uuid(1), 2]]),
      preorders: async () => new Map([[uuid(1), { status: "submitted", requires_reconfirmation: false, item_summary: "咖啡 ×1", guest_notes: null, internal: "hidden" }]]),
      visitCounts: async () => new Map([[row.phone, 3]]),
    };
    const out = await listReservationsForAdmin(params({ id: uuid(1), listContract: "v2" }), { db, enrichDeps });
    expect(callOf(queries.find((query) => query.table === "reservations")!, "select")?.[1]).toBe(v2Select);
    expect(out.items[0]).toEqual({
      id: uuid(1), room_id: "r1", customer_name: "測試客人", phone: row.phone, start_time: row.start_time,
      end_time: row.end_time, status: "confirmed", total_price: 500, guest_count: 2, notes: null,
      booking_code: "ABC123", created_at: row.created_at, is_notified: true, is_deposit_paid: true,
      deposit_paid_on: "2026-09-02", deposit_last_five: "12345", deposit_payment_note: "測試",
      deposit_approved_notified_at: "2026-09-03T00:00:00Z", guest_confirmed_at: null,
      room_with_branch: { id: "r1", name: "A 包廂", branch: { name: "大安" } },
      pending_payment_reviews: 2, visit_count: 3, deposit_auto_cancelled: false, has_line_user: true,
      preorder: { status: "submitted", requires_reconfirmation: false, item_summary: "咖啡 ×1", guest_notes: null },
    });
    const legacy = await listReservationsForAdmin(params({ id: uuid(1) }), { db, enrichDeps });
    expect(legacy.items[0]).toHaveProperty("line_user_id", "line-id");
    expect(legacy.items[0]).toHaveProperty("future_internal_column", "future");
  });

  it("reuses the legacy database query for the same request when an older schema lacks an optional column", async () => {
    const current = { ...res(1, "confirmed", "2026-10-21T06:00:00Z"), line_user_id: "fixture-line-id", internal: "private" };
    const { db, queries } = fakeDb((q) => {
      if (q.table === "rooms") return { data: rooms };
      if (callOf(q, "select")?.[1] === v2Select) {
        return { error: { code: "42703", message: "column reservations.guest_confirmed_at does not exist" } };
      }
      return { data: callOf(q, "gte") ? [current] : [] };
    });
    const out = await listReservationsForAdmin(params({ scope: "active", listContract: "v2" }), { db, now: NOW, enrichDeps: noEnrich });
    const reads = queries.filter((query) => query.table === "reservations");
    expect(reads.map((q) => callOf(q, "select")?.[1])).toEqual([v2Select, legacySelect, legacySelect]);
    expect(reads[0].calls.slice(1)).toEqual(reads[1].calls.slice(1));
    expect(reads.every((q) => has(q, "in", "room_id", ["r1", "r2"]))).toBe(true);
    expect(out.items).toHaveLength(1);
    expect(out.items[0]).toHaveProperty("has_line_user", true);
    expect(out.items[0]).not.toHaveProperty("line_user_id");
    expect(out.items[0]).not.toHaveProperty("internal");
  });

  it.each([
    { code: "42501", message: "permission denied for guest_confirmed_at" },
    { code: "42703", message: "column reservations.start_time does not exist" },
  ])("does not broaden v2 queries for an unrelated database error", async (error) => {
    const { db, queries } = fakeDb((q) => q.table === "rooms" ? { data: rooms } : { error });
    await expect(listReservationsForAdmin(params({ listContract: "v2" }), { db, enrichDeps: noEnrich })).rejects.toThrow(error.message);
    expect(queries.filter((q) => q.table === "reservations")).toHaveLength(1);
  });

  it.each([
    { line: "id", expected: true },
    { line: null, expected: false },
    { line: "", expected: false },
    { line: undefined, expected: undefined },
  ])("projects binding presence without exposing the identifier: $expected", async ({ line, expected }) => {
    const row = { ...res(1, "confirmed", "2026-10-01T06:00:00+00:00"), ...(line === undefined ? {} : { line_user_id: line }) };
    const { db } = fakeDb((q) => (q.table === "rooms" ? { data: rooms } : { data: [row] }));
    const out = await listReservationsForAdmin(params({ id: uuid(1), listContract: "v2" }), { db, enrichDeps: noEnrich });
    expect(out.items[0]).not.toHaveProperty("line_user_id");
    if (expected === undefined) expect(out.items[0]).not.toHaveProperty("has_line_user");
    else expect(out.items[0]).toHaveProperty("has_line_user", expected);
  });

  it("a branch without rooms returns an empty list without querying reservations", async () => {
    const { db, queries } = fakeDb(() => ({ data: [] }));
    const out = await listReservationsForAdmin(params(), { db, enrichDeps: noEnrich });
    expect(out.items).toEqual([]);
    expect(queries.map((q) => q.table)).toEqual(["rooms"]);
  });
});

describe("enrichReservationRows", () => {
  const rows = [res(1, "cancelled", "2026-10-01T06:00:00+00:00"), res(2, "completed", "2026-10-02T06:00:00+00:00")];

  it("attaches pending reviews, preorders, auto-cancel labels and visit counts", async () => {
    const out = await enrichReservationRows(rows, {
      pendingCounts: async () => new Map([[uuid(1), 2]]),
      preorders: async () => new Map([[uuid(2), { status: "submitted" }]]),
      autoCancelled: async (ids) => new Set(ids),
      visitCounts: async () => new Map([["091", 4]]),
    });
    expect(out.warnings).toEqual([]);
    expect(out.rows[0]).toMatchObject({ pending_payment_reviews: 2, deposit_auto_cancelled: true, visit_count: 4, preorder: null });
    expect(out.rows[1]).toMatchObject({ pending_payment_reviews: 0, deposit_auto_cancelled: false, preorder: { status: "submitted" } });
  });

  it("turns each failed enrichment into a visible warning and still returns the rows", async () => {
    const out = await enrichReservationRows(rows, {
      pendingCounts: async () => {
        throw new Error("URI too long");
      },
      preorders: async () => {
        throw new Error("boom");
      },
      autoCancelled: async (_ids, onError) => {
        onError(new Error("partial"));
        return new Set();
      },
      visitCounts: async () => {
        throw new Error("boom");
      },
    });
    expect(out.rows).toHaveLength(2);
    expect(out.warnings).toEqual([
      "付款待審核標記暫時無法載入",
      "預點餐摘要暫時無法載入",
      "「未付訂金自動取消」標記可能不完整",
      "熟客標記暫時無法載入",
    ]);
    expect(out.rows[0]).not.toHaveProperty("visit_count");
  });
});

describe("fetchPhoneVisitCounts", () => {
  it("counts non-cancelled bookings per phone, 50 phones per query", async () => {
    const phones = Array.from({ length: 120 }, (_, i) => `09${i}`);
    const { db, queries } = fakeDb(() => ({ data: [{ phone: "090" }, { phone: "090" }, { phone: "091" }] }));
    const counts = await fetchPhoneVisitCounts(db, ["r1"], [...phones, "090", ""]);
    expect(queries).toHaveLength(3);
    expect(has(queries[0], "neq", "status", "cancelled")).toBe(true);
    expect(counts.get("090")).toBe(6);
  });
});

describe("fetchReservationsOverlapping", () => {
  const W1 = { fromIso: "2026-10-14T16:00:00.000Z", toIso: "2026-10-21T16:00:00.000Z" };
  const W2 = { fromIso: "2026-10-25T05:00:00.000Z", toIso: "2026-10-25T05:00:00.001Z" };

  it("only reads rows overlapping each window, inside the branch's rooms, paging past 1000 rows", async () => {
    const page1 = Array.from({ length: 1000 }, (_, i) => res(i + 1, "confirmed", new Date(Date.parse("2026-10-15T00:00:00Z") + i * 60000).toISOString()));
    const page2 = [res(5000, "confirmed", "2026-10-21T06:00:00.000Z")];
    const nowRow = res(6000, "checked_in", "2026-10-25T04:00:00.000Z");
    const { db, queries } = fakeDb((q) => {
      if (q.table === "rooms") return { data: rooms };
      if (has(q, "gt", "end_time", W2.fromIso)) return { data: [nowRow, page2[0]] };
      const [, from] = callOf(q, "range") as [string, number, number];
      return { data: from === 0 ? page1 : page2 };
    });
    const out = await fetchReservationsOverlapping("b1", [W1, W2], { db });
    const reads = queries.filter((q) => q.table === "reservations");
    expect(reads).toHaveLength(3);
    expect(has(reads[0], "in", "room_id", ["r1", "r2"])).toBe(true);
    expect(has(reads[0], "lt", "start_time", W1.toIso)).toBe(true);
    expect(has(reads[0], "gt", "end_time", W1.fromIso)).toBe(true);
    expect(has(reads[0], "range", 0, 999)).toBe(true);
    expect(has(reads[1], "range", 1000, 1999)).toBe(true);
    // 兩個窗重疊到的同一筆只出現一次，整體舊到新
    expect(out).toHaveLength(1002);
    expect(out[out.length - 1].id).toBe(nowRow.id);
    expect(out.filter((r) => r.id === page2[0].id)).toHaveLength(1);
  });

  it("returns nothing without querying reservations when the branch has no rooms", async () => {
    const { db, queries } = fakeDb((q) => (q.table === "rooms" ? { data: [] } : { data: [res(1, "confirmed", "2026-10-20T06:00:00Z")] }));
    expect(await fetchReservationsOverlapping("b1", [W1], { db })).toEqual([]);
    expect(queries.some((q) => q.table === "reservations")).toBe(false);
  });

  it("surfaces a query error instead of returning a partial list", async () => {
    const { db } = fakeDb((q) => (q.table === "rooms" ? { data: rooms } : { error: { message: "boom" } }));
    await expect(fetchReservationsOverlapping("b1", [W1], { db })).rejects.toThrow("boom");
  });
});
