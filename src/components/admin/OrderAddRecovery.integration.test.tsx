// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ADD_WARNING_KEY } from "@/lib/session-add-warning-research";
import ReservationOrderPage from "@/app/admin/reservation-orders/[id]/page";
import { RoomCheckoutPanel } from "./RoomCheckoutPanel";

vi.mock("next/navigation", () => ({ useParams: () => ({ id: "res-1" }) }));
const menu = { categories: [{ id: "c1", name: "飲料" }], items: [{ id: "m1", name: "咖啡", price: 100, category_id: "c1", is_available: true, options: [] }] };
const view = { reservation: { customer_name: "測試客人", booking_code: "ABC123", start_time: "2026-10-15T06:00:00Z", status: "checked_in", room: { name: "A", branch_id: "b1" } }, preorder: null,
  order: { id: "o1", paid_at: null, total_amount: 0, order_items: [] },
  billing: { start_time: "2026-10-15T06:00:00Z", end_time: "2026-10-15T08:00:00Z", status: "checked_in", total_price: 100, is_deposit_paid: false, next_start: null, bill: null } };

describe("add recovery across both staff entry points", () => {
  beforeEach(() => { localStorage.clear(); sessionStorage.clear(); });
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); localStorage.clear(); });

  it("checks the same request in the room panel after a lost response on the standalone page", async () => {
    const posts: Array<{ action: string; idempotency_key: string; items?: unknown }> = [];
    let writes = 0;
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (url.startsWith("/api/menu?")) return Response.json(menu);
      if (init?.method === "POST") {
        const body = JSON.parse(String(init.body));
        posts.push(body);
        if (posts.length === 1) { writes++; throw new TypeError("lost response after commit"); }
        if (body.action === "add_items") writes++;
        return Response.json({ ok: true, state: "committed" });
      }
      return Response.json(view);
    }));
    const first = render(<ReservationOrderPage />);
    fireEvent.click(await screen.findByRole("checkbox", { name: "選擇咖啡" }));
    fireEvent.click(screen.getByRole("button", { name: "加入訂單" }));
    await screen.findByRole("button", { name: "查詢加點結果" });
    expect((screen.getByRole("button", { name: "加入訂單" }) as HTMLButtonElement).disabled).toBe(true);
    first.unmount();
    render(<RoomCheckoutPanel reservationId="res-1" roomName="A" branchId="b1" nowMs={Date.parse("2026-10-15T07:00:00Z")} onClose={() => {}} onChanged={() => {}} />);
    const retry = await screen.findByRole("button", { name: "查詢加點結果" });
    expect(posts).toHaveLength(1); // reopening never silently resends
    fireEvent.click(retry);
    await waitFor(() => expect(screen.queryByRole("button", { name: "查詢加點結果" })).toBeNull());
    expect(posts).toHaveLength(2);
    expect(posts[1].idempotency_key).toBe(posts[0].idempotency_key);
    expect(posts[1].action).toBe("add_status");
    expect(posts[1].items).toBeUndefined();
    expect(writes).toBe(1);
    await screen.findByText(/這筆加點已完成/);
    expect(screen.queryByText(/尚未確認|仍需人工核對/)).toBeNull();
    expect(JSON.parse(sessionStorage.getItem(ADD_WARNING_KEY)!).entries).toEqual([]);
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    fireEvent.click(screen.getByRole("button", { name: /咖啡.*100/ }));
    expect(confirm).toHaveBeenCalledWith(expect.stringMatching(/已完成.*你仍要加點嗎/));
    expect(posts).toHaveLength(2);
  });

  it("does not display stored order details before reservation access is authorized", async () => {
    const key = "11111111-1111-1111-1111-111111111111";
    localStorage.setItem(`sunrise.order-add.pending.v1:res-1:${key}`, JSON.stringify({ version: 1, reservationId: "res-1", key,
      items: [{ menu_item_id: "m1", quantity: 1 }], itemNames: ["敏感餐點名稱"] }));
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: "forbidden" }, { status: 403 })));
    render(<ReservationOrderPage />);
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.queryByText(/敏感餐點名稱/)).toBeNull();
    expect(screen.queryByRole("button", { name: "查詢加點結果" })).toBeNull();
  });

  it("asks for confirmation and sends only the request key when safely cancelling", async () => {
    const key = "11111111-1111-4111-8111-111111111111";
    localStorage.setItem(`sunrise.order-add.pending.v1:res-1:${key}`, JSON.stringify({ version: 2, reservationId: "res-1", key }));
    const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.startsWith("/api/menu?")) return Response.json(menu);
      if (init?.method === "POST") return Response.json({ ok: true, state: "canceled" });
      return Response.json(view);
    });
    vi.stubGlobal("fetch", fetcher);
    vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
    render(<ReservationOrderPage />);
    const button = await screen.findByRole("button", { name: "安全取消未完成的加點" });
    fireEvent.click(button);
    expect(fetcher.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(0);
    expect(localStorage.length).toBe(1);
    fireEvent.click(button);
    await waitFor(() => expect(localStorage.length).toBe(0));
    const sent = fetcher.mock.calls.filter(([, init]) => init?.method === "POST");
    expect(sent).toHaveLength(1);
    expect(JSON.parse(String(sent[0][1]?.body))).toEqual({ action: "cancel_add", idempotency_key: key });
    expect((await screen.findByRole("status")).textContent).toContain("安全取消");
  });

  it.each(["committed", "canceled"] as const)("resolves only the exact %s request and retains older anonymous warnings", async (state) => {
    const legacy = { n: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", status: "unknown" };
    sessionStorage.setItem(ADD_WARNING_KEY, JSON.stringify({ version: 1, entries: [legacy] }));
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    const sent: Array<{ action: string; idempotency_key: string }> = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (url.startsWith("/api/menu?")) return Response.json(menu);
      if (init?.method !== "POST") return Response.json(view);
      const body = JSON.parse(String(init.body));
      sent.push(body);
      if (body.action === "add_items") throw new TypeError("lost");
      return Response.json({ ok: true, state });
    }));
    render(<ReservationOrderPage />);
    fireEvent.click(await screen.findByRole("checkbox", { name: "選擇咖啡" }));
    fireEvent.click(screen.getByRole("button", { name: "加入訂單" }));
    await screen.findByText(/上次加點結果未確認/);
    const snapshot = () => JSON.parse(sessionStorage.getItem(ADD_WARNING_KEY)!);
    expect(snapshot().entries).toHaveLength(2);
    expect(JSON.stringify(snapshot())).not.toMatch(/res-1|咖啡|m1/);
    fireEvent.click(screen.getByRole("button", { name: "安全取消未完成的加點" }));
    await waitFor(() => expect(snapshot().entries).toEqual([legacy]));
    expect(sent).toHaveLength(2);
    expect(sent[1]).toEqual({ action: "cancel_add", idempotency_key: sent[0].idempotency_key });
    expect(screen.getByText(/本分頁有尚未確認/)).toBeTruthy();
    expect(screen.queryByText(/上次加點結果未確認/)).toBeNull();
    expect(await screen.findByText(state === "committed" ? /這筆加點已完成/ : /已安全取消/)).toBeTruthy();
    expect(confirm).toHaveBeenCalledTimes(2);
  });

  it.each(["page", "panel"].flatMap(where => ["incomplete", "unrelated", "offline"].map(problem => ({ where, problem }))))(
    "keeps a known receipt distinct from a $problem order on the $where", async ({ where, problem }) => {
    const key = "11111111-1111-4111-8111-111111111111";
    localStorage.setItem(`sunrise.order-add.pending.v1:res-1:${key}`, JSON.stringify({ version: 2, reservationId: "res-1", key }));
    sessionStorage.setItem(ADD_WARNING_KEY, JSON.stringify({ version: 1, entries: [{ n: key, status: "unknown" }] }));
    let reads = 0;
    const sent: unknown[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (url.startsWith("/api/menu?")) return Response.json(menu);
      if (init?.method === "POST") {
        sent.push(JSON.parse(String(init.body)));
        return Response.json({ ok: true, state: "committed" });
      }
      if (++reads !== 2) return Response.json(view);
      if (problem === "offline") throw new TypeError("offline");
      const order = problem === "incomplete" ? null : { ...view.order, reservation_id: "another-reservation" };
      return Response.json({ ...view, order });
    }));
    render(where === "page" ? <ReservationOrderPage /> :
      <RoomCheckoutPanel reservationId="res-1" roomName="A" branchId="b1" nowMs={Date.parse("2026-10-15T07:00:00Z")} onClose={() => {}} onChanged={() => {}} />);
    fireEvent.click(await screen.findByRole("button", { name: "查詢加點結果" }));
    await screen.findByText(/上次加點已完成，但畫面未更新/);
    const reload = await screen.findByRole("button", { name: "重新載入訂單" });
    await waitFor(() => expect((reload as HTMLButtonElement).disabled).toBe(false));
    expect(reads).toBe(2);
    expect(JSON.parse(sessionStorage.getItem(ADD_WARNING_KEY)!).entries).toEqual([{ n: key, status: "committed" }]);
    expect(screen.queryByText(/本分頁有尚未確認/)).toBeNull();
    fireEvent.click(reload);
    await waitFor(() => expect(screen.queryByText(/畫面未更新/)).toBeNull());
    expect(reads).toBe(3);
    expect(JSON.parse(sessionStorage.getItem(ADD_WARNING_KEY)!).entries).toEqual([]);
    expect(await screen.findByText(/這筆加點已完成/)).toBeTruthy();
    expect(sent).toEqual([{ action: "add_status", idempotency_key: key }]);
  });

  it.each(["pending", "unknown"])("never settles another tab's %s reminder from a legacy receipt", async (status) => {
    const key = "22222222-2222-4222-8222-222222222222";
    const other = { n: "33333333-3333-4333-8333-333333333333", status };
    const initial = JSON.stringify({ version: 1, entries: [other] });
    sessionStorage.setItem(ADD_WARNING_KEY, initial);
    localStorage.setItem(`sunrise.order-add.pending.v1:res-1:${key}`, JSON.stringify({ version: 2, reservationId: "res-1", key }));
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (url.startsWith("/api/menu?")) return Response.json(menu);
      if (init?.method === "POST") return Response.json({ ok: true, state: "committed" });
      return Response.json(view);
    }));
    render(<ReservationOrderPage />);
    fireEvent.click(await screen.findByRole("button", { name: "查詢加點結果" }));
    await screen.findByText(/這筆加點已完成/);
    expect(sessionStorage.getItem(ADD_WARNING_KEY)).toBe(initial);
    expect(screen.getByText(/本分頁有尚未確認/)).toBeTruthy();
    expect(screen.queryByText(/無法保存分頁提醒/)).toBeNull();
  });

  it.each(["switch", "review"])("keeps a late reload separate from a panel %s", async (action) => {
    const key = "44444444-4444-4444-8444-444444444444";
    const storageId = `sunrise.order-add.pending.v1:res-1:${key}`;
    localStorage.setItem(storageId, JSON.stringify({ version: 2, reservationId: "res-1", key }));
    sessionStorage.setItem(ADD_WARNING_KEY, JSON.stringify({ version: 1, entries: [{ n: key, status: "unknown" }] }));
    let finish!: (value: Response) => void;
    const held = new Promise<Response>(resolve => { finish = resolve; });
    let reads = 0;
    const writes: unknown[] = [];
    vi.spyOn(window, "confirm").mockReturnValue(true);
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (url.startsWith("/api/menu?")) return Response.json(menu);
      if (init?.method === "POST") {
        writes.push(JSON.parse(String(init.body)));
        return Response.json({ ok: true, state: "committed" });
      }
      return ++reads === 2 ? held : Response.json(view);
    }));
    const panel = (id: string) => <RoomCheckoutPanel reservationId={id} roomName="A" branchId="b1"
      nowMs={Date.parse("2026-10-15T07:00:00Z")} onClose={() => {}} onChanged={() => {}} />;
    const screenPanel = render(panel("res-1"));
    fireEvent.click(await screen.findByRole("button", { name: "查詢加點結果" }));
    await screen.findByText(/本分頁有已提交/);
    if (action === "switch") {
      screenPanel.rerender(panel("res-2"));
      await waitFor(() => expect(reads).toBe(3));
      screenPanel.rerender(panel("res-1"));
      await waitFor(() => expect(reads).toBe(4));
    } else {
      fireEvent.click(screen.getByRole("button", { name: /已核對所有可能相關/ }));
    }
    await act(async () => { finish(Response.json(view)); await held; });
    await waitFor(() => expect(localStorage.getItem(storageId)).toBeNull());
    expect(writes).toEqual([{ action: "add_status", idempotency_key: key }]);
    const entries = JSON.parse(sessionStorage.getItem(ADD_WARNING_KEY)!).entries;
    expect(entries).toEqual(action === "switch" ? [{ n: key, status: "committed" }] : []);
    expect(screen.queryByText(/無法保存分頁提醒/)).toBeNull();
    if (action === "switch") expect(screen.queryByText(/這筆加點已完成，請確認訂單/)).toBeNull();
  });
});
