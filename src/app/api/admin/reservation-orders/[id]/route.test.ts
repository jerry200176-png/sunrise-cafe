import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

type Call = { table: string; ops: Array<[string, unknown[]]> };
type Reply = { data: unknown; error: unknown };

const mocks = vi.hoisted(() => ({
  requirePermission: vi.fn(),
  getAdminContext: vi.fn(),
  getReservationForPreorder: vi.fn(),
  getReservationPreorder: vi.fn(),
  validateAndSnapshotItems: vi.fn(),
  transitionReservation: vi.fn(),
  logOps: vi.fn(),
  afterSettledComplete: vi.fn(),
  rpc: vi.fn(),
  calls: [] as Call[],
  respond: (() => ({ data: null, error: null })) as (call: Call) => Reply,
}));

function builder(table: string) {
  const call: Call = { table, ops: [] };
  mocks.calls.push(call);
  const self: Record<string, unknown> = {};
  for (const op of ["select", "eq", "neq", "gte", "is", "order", "limit", "in", "update", "insert", "delete"]) {
    self[op] = (...args: unknown[]) => { call.ops.push([op, args]); return self; };
  }
  self.single = () => Promise.resolve(mocks.respond(call));
  self.maybeSingle = () => Promise.resolve(mocks.respond(call));
  self.then = (ok: (value: Reply) => unknown, fail: (reason: unknown) => unknown) => Promise.resolve(mocks.respond(call)).then(ok, fail);
  return self;
}

vi.mock("@/lib/admin-api-auth", () => ({ requirePermission: mocks.requirePermission, getAdminContext: mocks.getAdminContext }));
vi.mock("@/lib/supabase-admin", () => ({ supabaseAdmin: () => ({ from: builder, rpc: mocks.rpc }) }));
vi.mock("@/lib/reservation-preorder", () => ({
  getReservationForPreorder: mocks.getReservationForPreorder,
  getReservationPreorder: mocks.getReservationPreorder,
  validateAndSnapshotItems: mocks.validateAndSnapshotItems,
  canonicalDraftItems: vi.fn((items) => items),
}));
vi.mock("@/lib/reservation-lifecycle", () => ({
  transitionReservation: mocks.transitionReservation,
  afterSettledComplete: mocks.afterSettledComplete,
  transitionHttp: () => ({ status: 409, body: { error: "blocked" } }),
}));
vi.mock("@/lib/ops-log", () => ({ logOps: mocks.logOps }));

import { GET, POST } from "./route";

const at = (hhmm: string) => new Date(`2026-10-14T${hhmm}:00+08:00`).toISOString();
const reservationRow = { id: "res-1", room_id: "room-a", start_time: at("14:00"), end_time: at("16:00"), status: "checked_in",
  total_price: 400, is_deposit_paid: true, room: { price_weekday: 200, price_weekend: 300 } };
let order: { id: string; paid_at: string | null; total_amount: number; order_items: unknown[] };
let nextGroups: Array<{ id: string; room_id: string; start_time: string; status: string }>;

const hasOp = (call: Call, op: string) => call.ops.some(([name]) => name === op);

function post(body: Record<string, unknown>) {
  return POST(new NextRequest("http://localhost/api/admin/reservation-orders/res-1", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  }), { params: Promise.resolve({ id: "res-1" }) });
}

function get() {
  return GET(new NextRequest("http://localhost/api/admin/reservation-orders/res-1"),
    { params: Promise.resolve({ id: "res-1" }) });
}

describe("POST /api/admin/reservation-orders/[id] — extend & checkout", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.calls.length = 0;
    mocks.rpc.mockReset();
    mocks.rpc.mockResolvedValue({ data: { committed: true, already_processed: false }, error: null });
    order = { id: "ord-1", paid_at: null, total_amount: 360, order_items: [] };
    nextGroups = [{ id: "res-2", room_id: "room-a", start_time: at("17:00"), status: "confirmed" }];
    mocks.requirePermission.mockResolvedValue(null);
    mocks.getAdminContext.mockResolvedValue({ user_id: "staff-1", role: "staff" });
    mocks.getReservationPreorder.mockResolvedValue(null);
    mocks.validateAndSnapshotItems.mockResolvedValue([{ source_menu_item_id: "m1", item_name_snapshot: "Coffee",
      quantity: 1, unit_price_snapshot: 100, selected_options_snapshot: [], special_notes: "" }]);
    mocks.getReservationForPreorder.mockResolvedValue({ id: "res-1", status: "checked_in", room: { name: "A", branch_id: "b1" } });
    mocks.transitionReservation.mockResolvedValue({ ok: true, status: "completed" });
    mocks.respond = (call) => {
      if (call.table === "orders" && hasOp(call, "update")) return { data: [{ id: "ord-1" }], error: null };
      if (call.table === "orders") return { data: order, error: null };
      if (call.table === "reservations" && hasOp(call, "update")) return { data: [{ id: "res-1" }], error: null };
      if (call.table === "reservations" && hasOp(call, "limit")) return { data: nextGroups, error: null };
      if (call.table === "reservations") return { data: reservationRow, error: null };
      // migration 尚未套用：延長紀錄表不存在 → 舊流程
      if (call.table === "reservation_extensions") return { data: null, error: { code: "PGRST205", message: "missing" } };
      return { data: null, error: null };
    };
  });

  describe("private order GET cache policy", () => {
    it("marks a successful authorized response private and non-storable", async () => {
      const response = await get();
      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toBe("private, no-store");
    });

    it("retains authentication denial without loading a reservation", async () => {
      mocks.requirePermission.mockResolvedValueOnce(Response.json({ error: "unauthorized" }, { status: 401 }));
      const response = await get();
      expect(response.status).toBe(401);
      expect(response.headers.get("cache-control")).toBe("private, no-store");
      expect(mocks.getReservationForPreorder).not.toHaveBeenCalled();
      expect(mocks.calls).toEqual([]);
    });

    it("retains cross-branch denial without loading an order", async () => {
      mocks.requirePermission.mockResolvedValueOnce(null)
        .mockResolvedValueOnce(Response.json({ error: "forbidden" }, { status: 403 }));
      const response = await get();
      expect(response.status).toBe(403);
      expect(response.headers.get("cache-control")).toBe("private, no-store");
      expect(mocks.requirePermission).toHaveBeenNthCalledWith(2, expect.anything(), "orders:read", "b1");
      expect(mocks.calls).toEqual([]);
    });

    it.each(["not found", "load error"])("marks %s responses non-storable", async (reason) => {
      if (reason === "not found") mocks.getReservationForPreorder.mockResolvedValueOnce(null);
      else mocks.getReservationForPreorder.mockRejectedValueOnce(new Error("synthetic failure"));
      const response = await get();
      expect(response.status).toBe(reason === "not found" ? 404 : 500);
      expect(response.headers.get("cache-control")).toBe("private, no-store");
    });

    it("marks parameter-resolution failures non-storable", async () => {
      const response = await GET(new NextRequest("http://localhost/api/admin/reservation-orders/res-1"),
        { params: Promise.reject(new Error("synthetic params failure")) });
      expect(response.status).toBe(500);
      expect(response.headers.get("cache-control")).toBe("private, no-store");
      expect(mocks.calls).toEqual([]);
    });
  });

  describe("billing on a database without the Stripe deposit column", () => {
    beforeEach(() => {
      mocks.getReservationForPreorder.mockResolvedValue({ id: "res-1", status: "confirmed", room: { name: "A", branch_id: "b1" } });
      const base = mocks.respond;
      mocks.respond = (call) => {
        const select = call.ops.find(([op]) => op === "select")?.[1][0];
        if (call.table === "reservations" && typeof select === "string" && select.split(",").includes("deposit_status")) {
          return { data: null, error: { code: "42703", message: "column reservations.deposit_status does not exist" } };
        }
        if (call.table === "orders" && !hasOp(call, "update")) return { data: null, error: null };
        if (call.table === "reservations" && !hasOp(call, "limit")) {
          return { data: { ...reservationRow, status: "confirmed" }, error: null };
        }
        return base(call);
      };
    });

    it("loads a confirmed reservation without an order and keeps the existing deposit credit", async () => {
      const response = await get();
      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toBe("private, no-store");
      expect(await response.json()).toMatchObject({
        reservation: { id: "res-1", status: "confirmed" },
        preorder: null,
        order: null,
        billing: { is_deposit_paid: true, bill: { depositCredit: 200 } },
      });
    });

    it("can confirm arrival before the optional deposit column is available", async () => {
      let checkedIn = false;
      const base = mocks.respond;
      mocks.respond = (call) => call.table === "orders" && checkedIn
        ? { data: order, error: null }
        : base(call);
      mocks.rpc.mockImplementation(async () => {
        checkedIn = true;
        return { data: { id: order.id }, error: null };
      });
      const response = await post({ action: "check_in" });
      expect(response.status).toBe(200);
      expect(mocks.rpc).toHaveBeenCalledWith("activate_reservation_order", { p_reservation_id: "res-1" });
      expect(await response.json()).toMatchObject({ ok: true, order: { id: order.id } });
    });

    it("retains an error for other undefined columns without retrying", async () => {
      const base = mocks.respond;
      const billingRead = (call: Call) => call.table === "reservations" && !hasOp(call, "limit");
      mocks.respond = (call) => billingRead(call)
        ? { data: null, error: { code: "42703", message: "column reservations.total_price does not exist" } }
        : base(call);
      expect((await get()).status).toBe(500);
      expect(mocks.calls.filter(billingRead)).toHaveLength(1);
    });
  });

  describe("add_items idempotency (#441)", () => {
    const body = { action: "add_items", idempotency_key: "request-000000000001", items: [{ menu_item_id: "m1", quantity: 1 }] };
    const rpcCalls = () => mocks.rpc.mock.calls.filter((call) => call[0] === "add_reservation_order_items_once");

    it("returns committed success when a refresh fails after the atomic transaction", async () => {
      const base = mocks.respond;
      mocks.respond = (call) => call.table === "orders" && call.ops.some(([op, args]) => op === "select" && args[0] === "*, order_items(*)") && rpcCalls().length
        ? { data: null, error: new Error("temporary reload failure") } : base(call);
      const response = await post(body);
      expect(rpcCalls()).toHaveLength(1);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ ok: true, committed: true, refresh_failed: true });
    });

    it("preserves the full response and sends server-derived snapshots to the transaction", async () => {
      const response = await post(body);
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({ ok: true, order, preorder: null, billing: { id: "res-1" } });
      expect(rpcCalls()).toHaveLength(1);
      expect(rpcCalls()[0][1]).toEqual(expect.objectContaining({ p_reservation_id: "res-1", p_order_id: "ord-1", p_request_key: body.idempotency_key,
        p_payload_hash: expect.stringMatching(/^[0-9a-f]{64}$/), p_items: [{ menu_item_id: "m1", item_name: "Coffee", quantity: 1, unit_price: 100, selected_options: [], special_notes: "" }] }));
      expect(mocks.validateAndSnapshotItems).toHaveBeenCalledWith(expect.objectContaining({ id: "res-1" }), body.items, false);
      expect(mocks.calls.some((call) => call.table === "order_items" && hasOp(call, "insert"))).toBe(false);
    });

    it("does not claim success when the transaction or status update fails", async () => {
      mocks.rpc.mockResolvedValue({ data: null, error: { message: "transaction failed" } });
      const response = await post(body);
      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({ error: expect.stringContaining("無法確認加點狀態") });
    });

    it("does not execute the transaction when catalogue validation fails", async () => {
      mocks.validateAndSnapshotItems.mockRejectedValue(new Error("cannot order unavailable item"));
      const response = await post(body);
      expect(response.status).toBe(409);
      expect(rpcCalls()).toHaveLength(0);
      expect(await response.json()).toEqual(expect.objectContaining({ add_outcome: "not_attempted" }));
    });

    it("requires a stable request key and fails closed when the ledger is unavailable", async () => {
      expect((await post({ action: "add_items", items: body.items })).status).toBe(400);
      const base = mocks.respond;
      mocks.respond = (call) => call.table === "reservation_order_add_requests" ? { data: null, error: { code: "PGRST205" } } : base(call);
      const response = await post(body);
      expect(response.status).toBe(409);
      expect(await response.json()).toEqual(expect.objectContaining({ add_outcome: "not_attempted" }));
      expect(rpcCalls()).toHaveLength(0);
    });

    it("replays a previously committed request even after checkout or menu changes", async () => {
      const { createHash } = await import("node:crypto");
      const hash = createHash("sha256").update(JSON.stringify(body.items)).digest("hex");
      const base = mocks.respond;
      mocks.respond = (call) => call.table === "reservation_order_add_requests" ? { data: { payload_hash: hash }, error: null } : base(call);
      mocks.getReservationForPreorder.mockResolvedValue({ id: "res-1", status: "completed", room: { name: "A", branch_id: "b1" } });
      mocks.validateAndSnapshotItems.mockRejectedValue(new Error("menu no longer available"));
      const response = await post(body);
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({ committed: true, already_processed: true });
      expect(rpcCalls()).toHaveLength(0);
      expect(mocks.validateAndSnapshotItems).not.toHaveBeenCalled();
    });

    it("rejects reusing a key for a different payload", async () => {
      const base = mocks.respond;
      mocks.respond = (call) => call.table === "reservation_order_add_requests" ? { data: { payload_hash: "x".repeat(64) }, error: null } : base(call);
      expect((await post(body)).status).toBe(409);
      expect(rpcCalls()).toHaveLength(0);
    });

    it("only reports committed or canceled with an authorized scoped ledger lookup", async () => {
      let response = await post({ action: "add_status", idempotency_key: body.idempotency_key });
      expect(await response.json()).toEqual({ ok: true, state: "unknown" });
      expect(mocks.requirePermission).toHaveBeenCalledWith(expect.anything(), "orders:write", "b1");
      const base = mocks.respond;
      mocks.respond = (call) => call.table === "reservation_order_add_requests" ? { data: { state: "committed" }, error: null } : base(call);
      response = await post({ action: "add_status", idempotency_key: body.idempotency_key });
      expect(await response.json()).toEqual({ ok: true, state: "committed" });
      mocks.requirePermission.mockResolvedValueOnce(new Response(null, { status: 403 }));
      response = await post({ action: "cancel_add", idempotency_key: body.idempotency_key });
      expect(response.status).toBe(403);
      expect(mocks.rpc).not.toHaveBeenCalledWith("cancel_reservation_order_add", expect.anything());
    });

    it("cancels through the locked tombstone RPC and fails closed on unknown output", async () => {
      mocks.rpc.mockResolvedValueOnce({ data: { state: "canceled" }, error: null });
      let response = await post({ action: "cancel_add", idempotency_key: body.idempotency_key });
      expect(await response.json()).toEqual({ ok: true, state: "canceled" });
      expect(mocks.rpc).toHaveBeenCalledWith("cancel_reservation_order_add", { p_reservation_id: "res-1", p_order_id: "ord-1", p_request_key: body.idempotency_key });
      mocks.rpc.mockResolvedValueOnce({ data: { state: "unknown" }, error: null });
      response = await post({ action: "cancel_add", idempotency_key: body.idempotency_key });
      expect(response.status).toBe(503);
    });

    it("refuses a canceled key before any new insert", async () => {
      const base = mocks.respond;
      mocks.respond = (call) => call.table === "reservation_order_add_requests" ? { data: { state: "canceled", payload_hash: "0".repeat(64) }, error: null } : base(call);
      expect((await post(body)).status).toBe(409);
      expect(rpcCalls()).toHaveLength(0);
    });

    it("marks a proven pre-RPC rejection without changing the error contract", async () => {
      const response = await post({ ...body, items: [] });
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ error: "缺少餐點", add_outcome: "not_attempted" });
      expect(rpcCalls()).toHaveLength(0);
      const oldClient = await post({ action: "replace_item" });
      expect(await oldClient.json()).toEqual({ error: "缺少餐點" });
    });

    it.each(["no order", "not checked in", "paid"])("marks %s only before the transaction", async (reason) => {
      if (reason === "paid") order.paid_at = new Date().toISOString();
      if (reason === "not checked in") mocks.getReservationForPreorder.mockResolvedValue({ id: "res-1", status: "completed", room: { branch_id: "b1" } });
      if (reason === "no order") {
        const base = mocks.respond;
        mocks.respond = (call) => call.table === "orders" && !hasOp(call, "update") ? { data: null, error: null } : base(call);
      }
      const response = await post(body);
      expect(response.status).toBe(409);
      expect(await response.json()).toEqual(expect.objectContaining({ add_outcome: "not_attempted", error: expect.any(String) }));
      expect(rpcCalls()).toHaveLength(0);
    });

    it.each(["add_request_canceled", "add_request_key_mismatch", "order_cannot_add"])("marks the rolled-back %s rejection as not attempted", async (code) => {
      mocks.rpc.mockResolvedValue({ data: null, error: { message: code } });
      const response = await post(body);
      expect(response.status).toBe(409);
      expect(await response.json()).toEqual(expect.objectContaining({ add_outcome: "not_attempted" }));
    });

    it.each([
      { message: "invalid_add_items" }, { message: "reservation_not_found" }, { message: "order_not_found" },
      { code: "23503", message: "insert or update violates foreign key constraint" },
    ])("marks the deterministic rejection %o as not attempted", async (error) => {
      mocks.rpc.mockResolvedValue({ data: null, error });
      const response = await post(body);
      expect(response.status).toBe(409);
      expect(await response.json()).toEqual(expect.objectContaining({ add_outcome: "not_attempted" }));
    });

    it("never marks an unknown transaction result as not attempted", async () => {
      mocks.rpc.mockResolvedValue({ data: null, error: { message: "connection reset" } });
      const response = await post(body);
      expect(response.status).toBe(503);
      expect(await response.json()).not.toHaveProperty("add_outcome");
    });
  });

  it("rejects an outdated displayed end before a legacy write", async () => {
    const response = await post({ action: "extend", expected_end_time: at("15:30"), end_time: at("16:30") });
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ code: "stale_end_time" });
    expect(mocks.calls.some(c => hasOp(c, "update"))).toBe(false);
    expect(mocks.logOps).not.toHaveBeenCalled();
  });

  it("extends the end time within the next group's start and returns the recomputed bill", async () => {
    const response = await post({ action: "extend", expected_end_time: at("16:00"), end_time: at("17:00") });
    expect(response.status).toBe(200);
    const update = mocks.calls.find((c) => c.table === "reservations" && hasOp(c, "update"))!;
    expect(update.ops.find(([op]) => op === "update")![1][0]).toEqual({ end_time: at("17:00") });
    expect(update.ops).toContainEqual(["eq", ["status", "checked_in"]]);
    const json = await response.json();
    expect(json.billing.next_start).toBe(at("17:00"));
    expect(json.billing.bill).toMatchObject({ foodTotal: 360 });
    expect(mocks.logOps).toHaveBeenCalledWith("admin", "admin.reservation_extended", expect.objectContaining({ to: at("17:00") }));
  });

  it("never writes total_price on extend (no deposit re-request)", async () => {
    await post({ action: "extend", expected_end_time: at("16:00"), end_time: at("16:30") });
    const update = mocks.calls.find((c) => c.table === "reservations" && hasOp(c, "update"))!;
    expect(Object.keys(update.ops.find(([op]) => op === "update")![1][0] as object)).toEqual(["end_time"]);
  });

  it("refuses to overlap the next group in the same room", async () => {
    const response = await post({ action: "extend", expected_end_time: at("16:00"), end_time: at("17:30") });
    expect(response.status).toBe(409);
    expect((await response.json()).error).toMatch(/下一組/);
    expect(mocks.calls.some((c) => c.table === "reservations" && hasOp(c, "update"))).toBe(false);
  });

  it("refreshes on a lost conditional update after the legacy read", async () => {
    const base = mocks.respond;
    mocks.respond = (call) => call.table === "reservations" && hasOp(call, "update")
      ? { data: [], error: null } : base(call);
    const response = await post({ action: "extend", expected_end_time: at("16:00"), end_time: at("16:30") });
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ code: "stale_end_time" });
    const update = mocks.calls.find(c => c.table === "reservations" && hasOp(c, "update"))!;
    expect(update.ops).toContainEqual(["eq", ["end_time", at("16:00")]]);
    expect(mocks.logOps).not.toHaveBeenCalled();
  });

  it("maps a DB exclusion violation to 409", async () => {
    nextGroups = [];
    const base = mocks.respond;
    mocks.respond = (call) => call.table === "reservations" && hasOp(call, "update")
      ? { data: null, error: { code: "23P01", message: "conflicting key value violates exclusion constraint" } } : base(call);
    const response = await post({ action: "extend", expected_end_time: at("16:00"), end_time: at("18:00") });
    expect(response.status).toBe(409);
  });

  it("refuses extend before check-in but allows it after a food-only settlement", async () => {
    mocks.getReservationForPreorder.mockResolvedValue({ id: "res-1", status: "confirmed", room: { name: "A", branch_id: "b1" } });
    expect((await post({ action: "extend", expected_end_time: at("16:00"), end_time: at("16:30") })).status).toBe(409);
    mocks.getReservationForPreorder.mockResolvedValue({ id: "res-1", status: "checked_in", room: { name: "A", branch_id: "b1" } });
    order.paid_at = at("15:00");
    expect((await post({ action: "extend", expected_end_time: at("16:00"), end_time: at("16:30") })).status).toBe(200);
  });

  // 14:00–16:00 weekday at 200/h = 400, food 360, paid deposit 50% of 400 = 200 → due 560
  const DUE = 560;
  const writesPaidAt = (call: Call) => call.table === "orders"
    && call.ops.some(([op, args]) => op === "update" && "paid_at" in (args[0] as object));
  const paidUpdate = () => mocks.calls.find(writesPaidAt);

  it("checkout records payment, then completes the reservation", async () => {
    const order: string[] = [];
    mocks.transitionReservation.mockImplementation(async () => { order.push("complete"); return { ok: true, status: "completed" }; });
    const base = mocks.respond;
    mocks.respond = (call) => { if (writesPaidAt(call)) order.push("paid"); return base(call); };
    const response = await post({ action: "checkout", expected_due: DUE });
    expect(response.status).toBe(200);
    expect(order).toEqual(["paid", "complete"]);
    expect(mocks.transitionReservation).toHaveBeenCalledWith("res-1", { type: "complete" }, expect.objectContaining({ kind: "admin" }));
    expect(mocks.logOps).toHaveBeenCalledWith("admin", "admin.room_checked_out", expect.objectContaining({ reservation_id: "res-1", due: DUE }));
  });

  it("checkout refuses when the confirmed amount no longer matches, and writes nothing", async () => {
    const response = await post({ action: "checkout", expected_due: DUE - 100 });
    expect(response.status).toBe(409);
    expect((await response.json()).error).toMatch(/金額剛剛有變動/);
    expect(mocks.transitionReservation).not.toHaveBeenCalled();
    expect(paidUpdate()).toBeUndefined();
    expect((await post({ action: "checkout" })).status).toBe(409);
  });

  it("checkout does not charge food again when the order was already settled", async () => {
    order.paid_at = at("15:00");
    const stale = await post({ action: "checkout", expected_due: DUE });
    expect(stale.status).toBe(409);
    const response = await post({ action: "checkout", expected_due: DUE - 360 });
    expect(response.status).toBe(200);
    expect(paidUpdate()).toBeUndefined();
    expect(mocks.transitionReservation).toHaveBeenCalledTimes(1);
  });

  it("checkout stops with 409 when another terminal recorded the payment first", async () => {
    const base = mocks.respond;
    mocks.respond = (call) => writesPaidAt(call) ? { data: [], error: null } : base(call);
    const response = await post({ action: "checkout", expected_due: DUE });
    expect(response.status).toBe(409);
    expect((await response.json()).error).toMatch(/另一台/);
    expect(mocks.transitionReservation).not.toHaveBeenCalled();
  });

  it("does not credit a refunded deposit", async () => {
    const base = mocks.respond;
    mocks.respond = (call) => call.table === "reservations" && !hasOp(call, "update") && !hasOp(call, "limit")
      ? { data: { ...reservationRow, deposit_status: "refunded" }, error: null } : base(call);
    const response = await post({ action: "checkout", expected_due: DUE + 200 });
    expect(response.status).toBe(200);
  });

  it("checkout undoes payment when items changed between the amount check and the payment write", async () => {
    const base = mocks.respond;
    mocks.respond = (call) => call.table === "orders" && call.ops.some(([op, args]) => op === "select" && args[0] === "total_amount")
      ? { data: { total_amount: 480 }, error: null } : base(call);
    const response = await post({ action: "checkout", expected_due: DUE });
    expect(response.status).toBe(409);
    expect((await response.json()).error).toMatch(/金額變了/);
    expect(mocks.transitionReservation).not.toHaveBeenCalled();
    expect(mocks.calls.filter((c) => c.table === "orders"
      && c.ops.some(([op, args]) => op === "update" && (args[0] as { paid_at?: unknown }).paid_at === null))).toHaveLength(1);
  });

  const undoWrites = () => mocks.calls.filter((c) => c.table === "orders"
    && c.ops.some(([op, args]) => op === "update" && (args[0] as { paid_at?: unknown }).paid_at === null));

  it("checkout undoes its own payment write when the lifecycle refuses completion", async () => {
    mocks.transitionReservation.mockResolvedValue({ ok: false, code: "invalid_transition", message: "x", httpStatus: 409 });
    expect((await post({ action: "checkout", expected_due: DUE })).status).toBe(409);
    const written = (paidUpdate()!.ops.find(([op]) => op === "update")![1][0] as { paid_at: string }).paid_at;
    const undo = undoWrites();
    expect(undo).toHaveLength(1);
    expect(undo[0].ops).toContainEqual(["eq", ["paid_at", written]]);
  });

  it("checkout undoes its payment write when the lifecycle throws", async () => {
    mocks.transitionReservation.mockRejectedValue(new Error("boom"));
    expect((await post({ action: "checkout", expected_due: DUE })).status).toBe(500);
    expect(undoWrites()).toHaveLength(1);
  });

  it("checkout keeps the payment when the lifecycle throws after already completing the stay", async () => {
    mocks.transitionReservation.mockRejectedValue(new Error("side effect failed"));
    mocks.respond = ((base) => (call: Call) => call.table === "reservations" && call.ops.some(([op, args]) => op === "select" && args[0] === "status")
      ? { data: { status: "completed" }, error: null } : base(call))(mocks.respond);
    expect((await post({ action: "checkout", expected_due: DUE })).status).toBe(200);
    expect(undoWrites()).toHaveLength(0);
  });
  it("blocks adding or changing dishes after the stay is completed, but still allows marking served", async () => {
    mocks.getReservationForPreorder.mockResolvedValue({ id: "res-1", status: "completed", room: { name: "A", branch_id: "b1" } });
    for (const body of [
      { action: "add_items", idempotency_key: "request-000000000001", items: [{ menu_item_id: "m1", quantity: 1 }] },
      { action: "replace_item", item_id: "i1", item: { menu_item_id: "m1", quantity: 1 } },
      { action: "update_quantity", item_id: "i1", quantity: 2 },
      { action: "remove_item", item_id: "i1" },
    ]) {
      expect((await post(body)).status, body.action).toBe(409);
    }
    expect(mocks.calls.some((call) => call.table === "order_items")).toBe(false);
    mocks.respond = ((base) => (call: Call) => call.table === "order_items" ? { data: [{ id: "i1" }], error: null } : base(call))(mocks.respond);
    expect((await post({ action: "serve_item", item_id: "i1" })).status).toBe(200);
  });

  it("checks a restored reservation back in through the lifecycle, keeping its existing order", async () => {
    mocks.getReservationForPreorder.mockResolvedValue({ id: "res-1", status: "confirmed", room: { name: "A", branch_id: "b1" } });
    mocks.transitionReservation.mockResolvedValue({ ok: true, status: "checked_in" });
    expect((await post({ action: "check_in" })).status).toBe(200);
    expect(mocks.transitionReservation).toHaveBeenCalledWith("res-1", { type: "check_in" }, expect.objectContaining({ kind: "admin" }));
    expect(mocks.calls.some((call) => call.table === "orders" && hasOp(call, "insert"))).toBe(false);
  });
  it("extend is conditional on the end time it read, so a concurrent extension gets 409", async () => {
    await post({ action: "extend", expected_end_time: at("16:00"), end_time: at("16:30") });
    const update = mocks.calls.find((call) => call.table === "reservations" && hasOp(call, "update"))!;
    expect(update.ops).toContainEqual(["eq", ["end_time", reservationRow.end_time]]);
    mocks.respond = ((base) => (call: Call) => call.table === "reservations" && hasOp(call, "update") ? { data: [], error: null } : base(call))(mocks.respond);
    expect((await post({ action: "extend", expected_end_time: at("16:00"), end_time: at("16:30") })).status).toBe(409);
  });

  it("refuses room checkout before the group has checked in", async () => {
    mocks.getReservationForPreorder.mockResolvedValue({ id: "res-1", status: "confirmed", room: { name: "A", branch_id: "b1" } });
    expect((await post({ action: "checkout", expected_due: DUE })).status).toBe(409);
    expect(mocks.calls.some(writesPaidAt)).toBe(false);
    expect(mocks.transitionReservation).not.toHaveBeenCalled();
  });
  it("checkout also requires the confirmed refund to match", async () => {
    mocks.respond = ((base) => (call: Call) => call.table === "reservations" && !hasOp(call, "update") && !hasOp(call, "limit")
      ? { data: { ...reservationRow, end_time: at("14:30") }, error: null } : base(call))(mocks.respond);
    order.total_amount = 0;
    // 14:00–14:30 at 200/h = 100, deposit 200 → refund 100
    expect((await post({ action: "checkout", expected_due: 0, expected_refund: 50 })).status).toBe(409);
    expect(mocks.calls.some(writesPaidAt)).toBe(false);
    expect((await post({ action: "checkout", expected_due: 0, expected_refund: 100 })).status).toBe(200);
  });
  it("refuses to mark dishes served before a restored group checks in", async () => {
    mocks.getReservationForPreorder.mockResolvedValue({ id: "res-1", status: "confirmed", room: { name: "A", branch_id: "b1" } });
    expect((await post({ action: "serve_item", item_id: "i1" })).status).toBe(409);
    expect(mocks.calls.some((call) => call.table === "order_items")).toBe(false);
  });
});

describe("POST /api/admin/reservation-orders/[id] — settlement RPCs (#444 migration applied)", () => {
  let extensions: Array<{ minutes: number; fee: number }>;
  let status: string;
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.calls.length = 0;
    extensions = [];
    status = "checked_in";
    order = { id: "ord-1", paid_at: null, total_amount: 360, order_items: [] };
    nextGroups = [{ id: "res-2", room_id: "room-a", start_time: at("17:00"), status: "confirmed" }];
    mocks.requirePermission.mockResolvedValue(null);
    mocks.getAdminContext.mockResolvedValue({ user_id: "staff-1", role: "staff", branch_ids: ["b1"], legacy: false });
    mocks.getReservationPreorder.mockResolvedValue(null);
    mocks.getReservationForPreorder.mockImplementation(async () => ({ id: "res-1", status, room: { name: "A", branch_id: "b1" } }));
    mocks.rpc.mockResolvedValue({ data: { id: "set-1" }, error: null });
    mocks.respond = (call) => {
      if (call.table === "reservation_extensions") return { data: extensions, error: null };
      if (call.table === "orders" && hasOp(call, "update")) return { data: [{ id: "ord-1" }], error: null };
      if (call.table === "orders") return { data: order, error: null };
      if (call.table === "reservations" && hasOp(call, "limit")) return { data: nextGroups, error: null };
      if (call.table === "reservations") return { data: { ...reservationRow, status }, error: null };
      return { data: null, error: null };
    };
  });

  it("bills the booked price plus recorded extension fees, not the current hourly rate", async () => {
    // 預約 400，延長紀錄 +150（當時費率）；目前房價 200/hr 不影響
    extensions = [{ minutes: 30, fee: 150 }];
    const checkout = await post({ action: "checkout", expected_due: 400 + 150 + 360 - 200, expected_refund: 0, payment_method: "cash" });
    expect(checkout.status).toBe(200);
    expect(mocks.rpc).toHaveBeenCalledWith("settle_reservation_checkout", expect.objectContaining({
      p_reservation_id: "res-1", p_expected_before_discount: 710, p_expected_refund: 0, p_payment_method: "cash", p_amount_collected: 710,
      p_discount_amount: 0, p_actor_role: "staff",
    }));
    // 不再自己寫 paid_at 或走狀態轉換：都在 RPC 的 transaction 裡
    expect(mocks.calls.some((c) => c.table === "orders" && hasOp(c, "update") && JSON.stringify(c.ops).includes("paid_at"))).toBe(false);
    expect(mocks.transitionReservation).not.toHaveBeenCalled();
    expect(mocks.afterSettledComplete).toHaveBeenCalledWith("res-1", expect.objectContaining({ kind: "admin" }), "checked_in");
  });

  it("passes a manager discount through and charges the discounted amount", async () => {
    mocks.getAdminContext.mockResolvedValue({ user_id: "mgr-1", role: "branch_manager", branch_ids: ["b1"], legacy: false });
    const response = await post({ action: "checkout", expected_due: 560, expected_refund: 0, payment_method: "card",
      discount_amount: 60, discount_reason: "熟客" });
    expect(response.status).toBe(200);
    expect(mocks.rpc).toHaveBeenCalledWith("settle_reservation_checkout", expect.objectContaining({
      p_expected_before_discount: 560, p_amount_collected: 500, p_discount_amount: 60, p_discount_reason: "熟客", p_actor_role: "branch_manager",
    }));
  });

  it.each([
    ["staff", { user_id: "staff-1", role: "staff", branch_ids: ["b1"], legacy: false }],
    ["a manager of another branch", { user_id: "mgr-2", role: "branch_manager", branch_ids: ["b2"], legacy: false }],
  ])("refuses a discount from %s, using the session role (not the request body)", async (_who, ctx) => {
    mocks.getAdminContext.mockResolvedValue(ctx);
    const response = await post({ action: "checkout", expected_due: 560, expected_refund: 0, payment_method: "cash",
      discount_amount: 60, discount_reason: "熟客", role: "owner", p_actor_role: "owner" });
    expect(response.status).toBe(403);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("only lets an owner or the branch's manager hand back a refund", async () => {
    // 預約 400、訂金 200；提早離開紀錄 −350 → 包廂費 50，沒有餐費 → 要退 150
    extensions = [{ minutes: -90, fee: -350 }];
    order = { ...order, total_amount: 0 };
    const refundAt = { action: "checkout", expected_due: 0, expected_refund: 150, payment_method: "cash" };
    expect((await post(refundAt)).status).toBe(403);
    expect(mocks.rpc).not.toHaveBeenCalled();
    mocks.getAdminContext.mockResolvedValue({ user_id: "own-1", role: "owner", branch_ids: null, legacy: false });
    expect((await post(refundAt)).status).toBe(200);
    expect(mocks.rpc).toHaveBeenCalledWith("settle_reservation_checkout", expect.objectContaining({ p_expected_refund: 150, p_actor_role: "owner" }));
  });

  it("requires a payment method when money changes hands", async () => {
    const response = await post({ action: "checkout", expected_due: 560, expected_refund: 0 });
    expect(response.status).toBe(400);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it.each([
    ["amount_changed", 409], ["already_settled", 409], ["discount_not_allowed", 409], ["discount_reason_required", 409],
  ])("maps the RPC's %s to a readable %i", async (code, httpStatus) => {
    mocks.rpc.mockResolvedValue({ data: null, error: { code: "P0001", message: code } });
    const response = await post({ action: "checkout", expected_due: 560, expected_refund: 0, payment_method: "cash" });
    expect(response.status).toBe(httpStatus);
    expect((await response.json()).error).not.toBe(code);
    expect(mocks.afterSettledComplete).not.toHaveBeenCalled();
  });

  it("still returns success when the follow-up effects fail after the RPC committed", async () => {
    mocks.afterSettledComplete.mockRejectedValue(new Error("line down"));
    const response = await post({ action: "checkout", expected_due: 560, expected_refund: 0, payment_method: "cash" });
    expect(response.status).toBe(200);
    expect(mocks.logOps).toHaveBeenCalledWith("admin", "admin.room_checkout_side_effect_failed", expect.anything());
  });

  it.each([undefined, null, false, 0, "not-a-date", "2026-10-14T08:00:00", "2026-02-30T08:00:00Z", "2026-10-14T16:00:00+88:00"])(
    "does not extend from an absent or ambiguous displayed end time (%j)", async (expected_end_time) => {
      const response = await post({ action: "extend", end_time: at("16:30"), expected_end_time });
      expect(response.status).toBe(400);
      expect((await response.json()).error).toContain("重新整理");
      expect(mocks.rpc).not.toHaveBeenCalled();
      expect(mocks.calls.some(c => hasOp(c, "update"))).toBe(false);
    },
  );

  it("rejects an old +30 that would shorten a stay already extended to 17:00", async () => {
    const base = mocks.respond;
    mocks.respond = call => call.table === "reservations" && !hasOp(call, "limit")
      ? { data: { ...reservationRow, end_time: at("17:00") }, error: null } : base(call);
    const response = await post({ action: "extend", expected_end_time: at("16:00"), end_time: at("16:30") });
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ code: "stale_end_time" });
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(mocks.logOps).not.toHaveBeenCalled();
    expect(mocks.calls.some(c => hasOp(c, "update"))).toBe(false);
  });

  it("compares instants with their offsets, while keeping the database value as the write guard", async () => {
    const response = await post({ action: "extend", expected_end_time: "2026-10-14T16:00:00+08:00", end_time: at("16:30") });
    expect(response.status).toBe(200);
    expect(mocks.rpc).toHaveBeenCalledWith("extend_reservation_stay", expect.objectContaining({ p_expected_end: at("16:00") }));
  });

  it("extends through extend_reservation_stay with the end time it read", async () => {
    const response = await post({ action: "extend", expected_end_time: at("16:00"), end_time: at("16:30") });
    expect(response.status).toBe(200);
    expect(mocks.rpc).toHaveBeenCalledWith("extend_reservation_stay", expect.objectContaining({
      p_reservation_id: "res-1", p_expected_end: at("16:00"), p_new_end: at("16:30"),
    }));
    expect(mocks.calls.some((c) => c.table === "reservations" && hasOp(c, "update"))).toBe(false);
  });

  it("maps a concurrent extension and a slot conflict to 409", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: null, error: { code: "P0001", message: "stale_end_time" } });
    const conflict = await post({ action: "extend", expected_end_time: at("16:00"), end_time: at("16:30") });
    expect(conflict.status).toBe(409);
    expect(await conflict.json()).toMatchObject({ code: "stale_end_time" });
    mocks.rpc.mockResolvedValueOnce({ data: null, error: { code: "23P01", message: "conflicting key value" } });
    expect((await post({ action: "extend", expected_end_time: at("16:00"), end_time: at("16:30") })).status).toBe(409);
  });

  it("lets a stay extend past a group that was marked no_show", async () => {
    nextGroups = [{ id: "res-2", room_id: "room-a", start_time: at("16:30"), status: "no_show" }];
    const response = await post({ action: "extend", expected_end_time: at("16:00"), end_time: at("17:30") });
    expect(response.status).toBe(200);
    expect(mocks.rpc).toHaveBeenCalledWith("extend_reservation_stay", expect.anything());
  });

  it("settles leftover food on a cancelled stay as a food-only settlement", async () => {
    status = "cancelled";
    const response = await post({ action: "settle", payment_method: "line_pay" });
    expect(response.status).toBe(200);
    expect(mocks.rpc).toHaveBeenCalledWith("settle_reservation_checkout", expect.objectContaining({
      p_expected_before_discount: 360, p_expected_refund: 0, p_payment_method: "line_pay", p_amount_collected: 360,
    }));
  });

  it.each(["completed", "cancelled", "no_show"])("treats zero leftover food on a %s stay as a no-op success, not a 409 (#447 P2-2)", async (ended) => {
    status = ended;
    order = { ...order, total_amount: 0 };
    mocks.rpc.mockResolvedValue({ data: null, error: { code: "P0001", message: "nothing_to_settle" } });
    const response = await post({ action: "settle" });
    expect(response.status).toBe(200);
    expect(mocks.rpc).not.toHaveBeenCalled();
    // 舊流程只把 paid_at 補上（條件式更新），畫面上的「還沒記收款」就此消失
    expect(mocks.calls.some((c) => c.table === "orders" && hasOp(c, "update") && hasOp(c, "is"))).toBe(true);
  });

  it("keeps the in-room food-only payment on the old path so room checkout can follow", async () => {
    const response = await post({ action: "settle" });
    expect(response.status).toBe(200);
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(mocks.calls.some((c) => c.table === "orders" && hasOp(c, "update") && hasOp(c, "is"))).toBe(true);
  });
});
