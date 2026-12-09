import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";

const mocks = vi.hoisted(() => ({ auth: vi.fn(), createClient: vi.fn(), calls: [] as Array<[string, ...unknown[]]>, results: [] as unknown[] }));
vi.mock("@/lib/admin-api-auth", () => ({ requirePermission: mocks.auth }));
vi.mock("@supabase/supabase-js", () => ({ createClient: mocks.createClient }));
import { GET } from "./route";

const row = (n: number, created_at: string | null = "2026-10-31T10:00:00.123456+00:00") => ({
  id: `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`, created_at,
});
const v2row = (n: number, created_at: string | null = "2026-10-31T10:00:00.123456+00:00") => ({
  ...row(n, created_at), branch_id: "allowed", status: "pending", is_printed: false,
  total_amount: 125, notes: null, reservation_id: null, table: null, order_items: [],
});
const req = (query: string) => new NextRequest(`http://localhost/api/admin/orders?${query}`);

beforeEach(() => {
  mocks.calls.length = 0;
  mocks.results.length = 0;
  mocks.auth.mockReset().mockResolvedValue(null);
  const chain: Record<string, unknown> = {};
  for (const name of ["from", "select", "eq", "order", "limit", "or", "is", "lt", "in", "gte"]) {
    chain[name] = (...args: unknown[]) => { mocks.calls.push([name, ...args]); return chain; };
  }
  chain.then = (resolve: (value: unknown) => void) => resolve(mocks.results.shift());
  mocks.createClient.mockReset().mockReturnValue(chain);
});

describe("admin orders pagination", () => {
  it("returns only the v2 board and printer fields, including nested selections; legacy callers stay unchanged", async () => {
    const original = {
      ...row(3), branch_id: "allowed", status: "pending", total_amount: 125, notes: "少鹽", is_printed: false,
      reservation_id: null, internal_future_field: "do-not-expose", table: { number: "A1", secret: "private-table" },
      order_items: [{ id: "i1", item_name: "麵", quantity: 2, special_notes: "不加蔥", internal_note: "private-item", selected_options: [{ name: "大碗", group: "份量", delta: 25, secret: "private-option" }] }],
    };
    mocks.results.push({ data: [original], count: 1, error: null });
    const projected = await (await GET(req("branchId=allowed&limit=1&listContract=v2"))).json();
    expect(projected).toEqual({ items: [{ ...row(3), branch_id: "allowed", status: "pending", total_amount: 125, notes: "少鹽", is_printed: false, reservation_id: null,
      table: { number: "A1" }, order_items: [{ id: "i1", item_name: "麵", quantity: 2, special_notes: "不加蔥", selected_options: [{ name: "大碗" }] }] }], nextCursor: null });
    mocks.results.push({ data: [original], count: 1, error: null });
    const legacy = await (await GET(req("branchId=allowed&limit=1"))).json();
    expect(legacy).toEqual({ items: [original], nextCursor: null });
    mocks.results.push({ data: [original], count: 1, error: null });
    expect(await (await GET(req("branchId=allowed"))).json()).toEqual([original]);
    expect(mocks.calls.filter(([name]) => name === "select")).toEqual([
      ["select", "id,branch_id,status,created_at,total_amount,notes,is_printed,reservation_id,table:tables(number),order_items(id,item_name,quantity,special_notes,selected_options)", { count: "exact" }],
      ["select", "*, table:tables(number), order_items(*)", { count: "exact" }],
      ["select", "*, table:tables(number), order_items(*)", { count: "exact" }],
    ]);
  });

  it("keeps all retry pages narrowed when the optional reservation link column is missing", async () => {
    const oldRows = Array.from({ length: 101 }, (_, i) => ({ ...v2row(101 - i), reservation_id: undefined }));
    mocks.results.push(
      { data: null, count: null, error: { code: "42703", message: "column orders.reservation_id does not exist" } },
      { data: oldRows, count: 101, error: null },
      { data: [oldRows[100]], count: 1, error: null },
    );
    const response = await GET(req("branchId=allowed&listContract=v2"));
    expect(response.status).toBe(200);
    const orders = await response.json();
    expect(orders).toHaveLength(101);
    expect(orders[0]).not.toHaveProperty("reservation_id");
    expect(orders[100].id).toBe(row(1).id);
    const selects = mocks.calls.filter(([name]) => name === "select").map(([, fields]) => fields);
    expect(selects).toEqual([
      "id,branch_id,status,created_at,total_amount,notes,is_printed,reservation_id,table:tables(number),order_items(id,item_name,quantity,special_notes,selected_options)",
      "id,branch_id,status,created_at,total_amount,notes,is_printed,table:tables(number),order_items(id,item_name,quantity,special_notes,selected_options)",
      "id,branch_id,status,created_at,total_amount,notes,is_printed,table:tables(number),order_items(id,item_name,quantity,special_notes,selected_options)",
    ]);
  });

  it("does not retry or widen v2 if a required print column is missing", async () => {
    mocks.results.push({ data: null, count: null, error: { code: "42703", message: "column order_items.special_notes does not exist" } });
    const response = await GET(req("branchId=allowed&limit=1&listContract=v2"));
    expect(response.status).toBe(503);
    expect(await response.text()).not.toContain("special_notes");
    expect(mocks.calls.filter(([name]) => name === "select")).toHaveLength(1);
  });

  it("keeps v2 branch authorization and pagination; rejects malformed nested data without partial results", async () => {
    mocks.auth.mockResolvedValueOnce(NextResponse.json({ error: "denied" }, { status: 403 }));
    expect((await GET(req("branchId=other&limit=1&listContract=v2"))).status).toBe(403);
    expect(mocks.createClient).not.toHaveBeenCalled();
    mocks.results.push({ data: [v2row(3), v2row(2)], count: 2, error: null });
    const first = await (await GET(req("branchId=allowed&limit=1&scope=active&listContract=v2"))).json();
    expect(first.items).toEqual([v2row(3)]);
    mocks.results.push({ data: [v2row(2)], count: 1, error: null });
    expect(await (await GET(req(`branchId=allowed&limit=1&scope=active&listContract=v2&cursor=${first.nextCursor}`))).json()).toEqual({ items: [v2row(2)], nextCursor: null });
    mocks.results.push({ data: [{ ...v2row(1), order_items: [{ id: "i1", item_name: "麵", quantity: 1, special_notes: null, selected_options: [{ name: null }] }] }], count: 1, error: null });
    expect((await GET(req("branchId=allowed&limit=1&listContract=v2"))).status).toBe(503);
    mocks.results.push({ data: [], count: 0, error: null });
    expect(await (await GET(req("branchId=allowed&limit=1&listContract=v2"))).json()).toEqual({ items: [], nextCursor: null });
  });

  it.each([
    { table: ["invalid"], order_items: [] },
    { table: null, order_items: "invalid" },
    { table: null, order_items: [null] },
    { table: null, order_items: [{ id: "i", item_name: "麵", quantity: 1, special_notes: null, selected_options: "invalid" }] },
  ])("fails closed for malformed v2 nested values without leaking their contents", async (nested) => {
    mocks.results.push({ data: [{ ...v2row(1), internal: "private", ...nested }], count: 1, error: null });
    const response = await GET(req("branchId=allowed&limit=1&listContract=v2"));
    expect(response.status).toBe(503);
    expect(await response.text()).not.toContain("private");
  });

  it.each([
    { label: "numeric item note", changes: { order_items: [{ id: "i", item_name: "麵", quantity: 1, selected_options: null, special_notes: 0 }] } },
    { label: "object item note", changes: { order_items: [{ id: "i", item_name: "麵", quantity: 1, selected_options: null, special_notes: { text: "private" } }] } },
    { label: "missing item note", changes: { order_items: [{ id: "i", item_name: "麵", quantity: 1, selected_options: null }] } },
    { label: "missing selected options", changes: { order_items: [{ id: "i", item_name: "麵", quantity: 1, special_notes: null }] } },
    { label: "fractional quantity", changes: { order_items: [{ id: "i", item_name: "麵", quantity: 1.5, special_notes: null, selected_options: null }] } },
    { label: "numeric order note", changes: { notes: 0 } },
    { label: "object order note", changes: { notes: { text: "private" } } },
    { label: "bad table number", changes: { table: { number: { text: "private" } } } },
    { label: "missing table number", changes: { table: {} } },
    { label: "invalid time", changes: { created_at: "2026-02-30T00:00:00Z" } },
    { label: "numeric time", changes: { created_at: 0 } },
    { label: "null total", changes: { total_amount: null } },
    { label: "object total", changes: { total_amount: { value: 125 } } },
    { label: "invalid print flag", changes: { is_printed: null } },
    { label: "invalid status", changes: { status: "unknown" } },
  ])("v2 fails closed on $label while the old contract remains unchanged", async ({ changes }) => {
    const invalid = { ...v2row(1), ...changes };
    mocks.results.push({ data: [invalid], count: 1, error: null });
    const response = await GET(req("branchId=allowed&limit=1&listContract=v2"));
    expect(response.status).toBe(503);
    mocks.results.push({ data: [invalid], count: 1, error: null });
    expect((await (await GET(req("branchId=allowed&limit=1"))).json()).items).toEqual([invalid]);
  });

  it("accepts schema-legal null timestamp, notes, table and option values", async () => {
    const valid = { ...v2row(1, null), order_items: [{ id: "i", item_name: "麵", quantity: 0, special_notes: null, selected_options: null }] };
    mocks.results.push({ data: [valid], count: 1, error: null });
    const response = await GET(req("branchId=allowed&limit=1&listContract=v2"));
    expect(response.status).toBe(200);
    expect((await response.json()).items).toEqual([valid]);
  });
  it("keeps branch authorization before creating a database client", async () => {
    mocks.auth.mockResolvedValue(NextResponse.json({ error: "denied" }, { status: 403 }));
    expect((await GET(req("branchId=other&limit=1"))).status).toBe(403);
    expect(mocks.auth).toHaveBeenCalledWith(expect.anything(), "orders:read", "other");
    expect(mocks.createClient).not.toHaveBeenCalled();
  });

  it("uses time and id keyset with microseconds and branch filter", async () => {
    mocks.results.push({ data: [row(3), row(2)], count: 2, error: null });
    const first = await (await GET(req("branchId=allowed&limit=1"))).json();
    expect(first.items).toEqual([row(3)]);
    mocks.results.push({ data: [row(2)], count: 1, error: null });
    const second = await (await GET(req(`branchId=allowed&limit=1&cursor=${first.nextCursor}`))).json();
    expect(second).toEqual({ items: [row(2)], nextCursor: null });
    expect(mocks.calls).toContainEqual(["eq", "branch_id", "allowed"]);
    expect(mocks.calls).toContainEqual(["order", "id", { ascending: false }]);
    expect(mocks.calls.some((c) => c[0] === "or" && String(c[1]).includes("123456+00:00") && String(c[1]).includes(row(3).id))).toBe(true);
    expect((await GET(req(`branchId=other&limit=1&cursor=${first.nextCursor}`))).status).toBe(400);
  });

  it("continues through null timestamps without losing records", async () => {
    mocks.results.push({ data: [row(3, null), row(2, null)], count: 2, error: null });
    const first = await (await GET(req("branchId=allowed&limit=1"))).json();
    mocks.results.push({ data: [row(2, null)], count: 1, error: null });
    expect((await GET(req(`branchId=allowed&limit=1&cursor=${first.nextCursor}`))).status).toBe(200);
    expect(mocks.calls).toContainEqual(["is", "created_at", null]);
    expect(mocks.calls).toContainEqual(["lt", "id", row(3).id]);
  });

  it("limits printable rows to the fixed recent window, active statuses and unprinted rows", async () => {
    mocks.results.push({ data: [row(3), row(2)], count: 2, error: null });
    const since = "2026-10-31T02:00:00.000Z";
    const first = await (await GET(req(`branchId=allowed&scope=printable&since=${encodeURIComponent(since)}&limit=1`))).json();
    expect(mocks.calls).toContainEqual(["eq", "is_printed", false]);
    expect(mocks.calls).toContainEqual(["gte", "created_at", since]);
    expect(mocks.calls).toContainEqual(["in", "status", ["pending", "preparing", "ready"]]);
    expect((await GET(req(`branchId=allowed&scope=printable&since=2026-10-31T03%3A00%3A00.000Z&limit=1&cursor=${first.nextCursor}`))).status).toBe(400);
  });

  it("rejects invalid cursor, excessive limit and silent server-side truncation", async () => {
    expect((await GET(req("branchId=allowed&limit=101"))).status).toBe(400);
    expect((await GET(req("branchId=allowed&cursor=invalid"))).status).toBe(400);
    mocks.results.push({ data: [row(3)], count: 2, error: null });
    expect((await GET(req("branchId=allowed&limit=1"))).status).toBe(503);
  });

  it("preserves the legacy array response by fetching each page", async () => {
    const rows = Array.from({ length: 101 }, (_, index) => row(101 - index));
    mocks.results.push({ data: rows, count: 101, error: null }, { data: [rows[100]], count: 1, error: null });
    const response = await GET(req("branchId=allowed"));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(rows);
  });
});
