"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { AlertCircle, Check } from "lucide-react";
import { responseError, thrownMessage } from "@/lib/friendly-error";
import { fetchWithTimeout, readJsonWithTimeout } from "@/lib/fetch-with-timeout";
import { MenuPicker } from "@/components/MenuPicker";
import { selectionProblem } from "@/lib/option-sets";
import type { MenuItem, Order, OrderItem } from "@/types";
import type { DraftItemInput } from "@/lib/reservation-preorder";
import { ENDED_STAY_STATUSES, foodStillOwed } from "@/lib/room-checkout";
import { hasRefreshedOrder, useOrderAddRecovery, type PendingOrderAdd } from "@/lib/use-order-add-recovery";
import { OrderAddRecovery } from "@/components/admin/OrderAddRecovery";
import { useAddOutcomeWarning } from "@/lib/use-add-outcome-warning";
import { AddOutcomeWarning } from "@/components/admin/AddOutcomeWarning";
import { useTabAddWarning } from "@/lib/use-tab-add-warning";
import { TabAddWarning } from "@/components/admin/TabAddWarning";

type ReservationView = { customer_name: string; booking_code: string; start_time: string; status: string; room?: { name: string; branch_id: string } | { name: string; branch_id: string }[] | null };
type PreorderView = { status: string; guest_notes: string | null; draft_items: DraftItemInput[];
  requires_reconfirmation: boolean; reservation_preorder_items: Array<{ id: string; item_name_snapshot: string; quantity: number; selected_options_snapshot: Array<{ name: string }>; special_notes: string | null }> };
type View = { reservation: ReservationView; preorder: PreorderView | null; order: Order | null };

function isReservationView(value: unknown): value is View {
  if (!value || typeof value !== "object") return false;
  const data = value as Record<string, unknown>;
  if (!data.reservation || typeof data.reservation !== "object") return false;
  const reservation = data.reservation as Record<string, unknown>;
  if (typeof reservation.customer_name !== "string" || typeof reservation.status !== "string" ||
      typeof reservation.start_time !== "string" || !Number.isFinite(Date.parse(reservation.start_time))) return false;
  if (data.order === null) return true;
  if (!data.order || typeof data.order !== "object") return false;
  const order = data.order as Record<string, unknown>;
  return typeof order.id === "string" && Array.isArray(order.order_items) && order.order_items.every((item: unknown) => {
    if (!item || typeof item !== "object") return false;
    const row = item as Record<string, unknown>;
    return typeof row.id === "string" && typeof row.item_name === "string" && typeof row.quantity === "number" &&
      Number.isFinite(row.quantity) && (typeof row.unit_price === "number" || typeof row.unit_price === "string") &&
      Number.isFinite(Number(row.unit_price)) && (row.selected_options == null || (Array.isArray(row.selected_options) &&
        row.selected_options.every((option: unknown) => option && typeof option === "object" && typeof (option as Record<string, unknown>).name === "string")));
  });
}

export default function ReservationOrderPage() {
  const id = String(useParams().id);
  const currentId = useRef(id);
  currentId.current = id;
  const requestSequence = useRef(0);
  const mutationInFlight = useRef(false);
  const [view, setView] = useState<View | null>(null);
  const [menu, setMenu] = useState<MenuItem[]>([]);
  const [menuError, setMenuError] = useState("");
  const [preItems, setPreItems] = useState<DraftItemInput[]>([]);
  const [preNotes, setPreNotes] = useState("");
  const [newItems, setNewItems] = useState<DraftItemInput[]>([]);
  const [editingItem, setEditingItem] = useState<string | null>(null);
  const [editItems, setEditItems] = useState<DraftItemInput[]>([]);
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const tabWarning = useTabAddWarning();
  const addWarning = useAddOutcomeWarning(id, tabWarning);
  const recovery = useOrderAddRecovery(id);
  // An add whose result is unknown keeps its key; no new add until it is checked or safely canceled.
  const addBlocked = !recovery.ready || Boolean(recovery.storageError) || recovery.pending.length > 0;
  const mounted = useRef(false);
  const identity = useRef({ value: id, generation: 0 });
  if (identity.current.value !== id) identity.current = { value: id, generation: identity.current.generation + 1 };
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  const load = useCallback(async (requireOrder = false): Promise<boolean> => {
    if (currentId.current !== id) return false;
    const sequence = ++requestSequence.current;
    const isCurrent = () => sequence === requestSequence.current && currentId.current === id;
    const response = await fetchWithTimeout(`/api/admin/reservation-orders/${encodeURIComponent(id)}`, { cache: "no-store" });
    if (!isCurrent()) return false;
    if (!response.ok) {
      const message = await responseError(response);
      if (!isCurrent()) return false;
      throw new Error(message);
    }
    const data = await readJsonWithTimeout<unknown>(response);
    if (!isCurrent()) return false;
    if (!isReservationView(data) || (requireOrder && !hasRefreshedOrder(data.order, id))) throw new Error("訂單資料不完整，請重新載入");
    const next = data;
    const room = Array.isArray(next.reservation.room) ? next.reservation.room[0] : next.reservation.room;
    setView(next);
    setMenu([]);
    setMenuError("");
    setPreItems(next.preorder?.draft_items ?? []);
    setPreNotes(next.preorder?.guest_notes ?? "");
    setQuantities(Object.fromEntries((next.order?.order_items ?? []).map((item) => [item.id, item.quantity])));
    if (room?.branch_id) {
      try {
        const menuResponse = await fetchWithTimeout(`/api/menu?branchId=${encodeURIComponent(room.branch_id)}`);
        if (!menuResponse.ok) throw new Error(await responseError(menuResponse));
        const menuData = await readJsonWithTimeout<{ items?: MenuItem[] }>(menuResponse);
        if (isCurrent()) {
          setMenu((menuData.items ?? []).filter((item: MenuItem) => item.is_available));
        }
      } catch (cause) {
        if (isCurrent()) {
          setMenu([]);
          setMenuError(thrownMessage(cause, "餐點選單暫時無法載入"));
        }
      }
    }
    return isCurrent();
  }, [id]);

  useEffect(() => {
    const sequence = requestSequence.current + 1;
    setNotice("");
    setView(null);
    setMenu([]);
    setMenuError("");
    setError("");
    load().catch((cause) => {
      if (currentId.current === id && requestSequence.current === sequence) {
        setError(thrownMessage(cause, "載入失敗，請重新整理"));
      }
    });
  }, [id, load]);

  async function act(action: string, extra: Record<string, unknown> = {}) {
    if (mutationInFlight.current) return false;
    const operationGeneration = identity.current.generation;
    let tabOperation: ReturnType<typeof tabWarning.begin> = null;
    if (action === "add_items") {
      if (addBlocked) return false;
      const tabMessage = tabWarning.confirmationMessage();
      if (!addWarning.confirmBeforeAdd(id, tabMessage)) return false;
      tabOperation = tabWarning.begin();
      if (!tabOperation && !tabMessage.includes("無法保存分頁提醒") && !window.confirm("本次無法保存分頁提醒；關閉或重新整理後提示可能消失。你仍要送出嗎？")) return false;
    }
    mutationInFlight.current = true;
    setBusy(true); setError(""); setNotice("");
    let committed = false;
    try {
      if (action === "add_items") {
        const outcome = await recovery.begin(extra.items as DraftItemInput[], tabOperation?.operation);
        if (outcome.kind !== "committed") {
          tabWarning.mark(tabOperation, outcome.kind);
          if (outcome.kind === "unknown") addWarning.mark(id, "unknown", outcome.requestKey);
          if (currentId.current === id) setError(outcome.message);
          return false;
        }
        committed = true;
        tabWarning.mark(tabOperation, "committed");
        addWarning.mark(id, "committed_stale");
        await load(true).then((loaded) => {
          if (loaded && mounted.current && identity.current.generation === operationGeneration) {
            addWarning.refreshed(id);
            tabWarning.acknowledgeRefreshed(tabOperation);
          }
        }).catch(() => {
          addWarning.mark(id, "committed_stale");
          if (currentId.current === id) setNotice("已加入訂單，但畫面未能更新。請重新整理頁面確認，請勿再次加點。");
        });
        return true;
      }
      const response = await fetch(`/api/admin/reservation-orders/${encodeURIComponent(id)}`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, ...extra }),
      });
      if (!response.ok) throw new Error(await responseError(response));
      await load(addWarning.warning === "committed_stale");
      return true;
    } catch (cause) {
      if (action === "add_items") {
        if (!committed) tabWarning.mark(tabOperation, "unknown");
        addWarning.mark(id, committed ? "committed_stale" : "unknown", tabOperation?.operation);
      }
      if (currentId.current === id) setError(thrownMessage(cause));
      return false;
    }
    finally { mutationInFlight.current = false; setBusy(false); }
  }

  async function resolveAdd(record: PendingOrderAdd, cancel: boolean) {
    if (mutationInFlight.current) return;
    if (cancel && !window.confirm("若這筆加點尚未完成，系統會阻止原請求繼續寫入；若已完成，系統會顯示已完成，請先核對訂單。確定繼續？")) return;
    mutationInFlight.current = true;
    const generation = identity.current.generation;
    const stillViewing = () => mounted.current && identity.current.generation === generation && currentId.current === id;
    setBusy(true); setError(""); setNotice("");
    try {
      const state = await (cancel ? recovery.cancel(record) : recovery.check(record));
      await addWarning.refreshReceipt(record, state, { stillViewing, load, clearSelection: () => setNewItems([]) });
    } catch (cause) { if (stillViewing()) setError(thrownMessage(cause, "加點結果仍未確認，請稍後再試。")); }
    finally { mutationInFlight.current = false; setBusy(false); }
  }

  async function addSelected() {
    if (await act("add_items", { items: newItems })) setNewItems([]);
  }

  const room = Array.isArray(view?.reservation.room) ? view?.reservation.room[0] : view?.reservation.room;
  return <main className="min-h-screen bg-paper bg-morning px-4 py-6 text-ink">
    <div className="mx-auto max-w-3xl space-y-4">
      <Link href="/admin" className="inline-flex min-h-11 items-center text-sm font-medium text-caramel-deeper">← 返回訂位後台</Link>
      <header className="border-b border-oak/60 pb-4">
        <h1 className="font-serif text-3xl font-medium">訂位餐點管理</h1>
        {view && <p className="mt-2 text-body text-ink-soft">{view.reservation.customer_name} · {room?.name ?? "包廂"} · 代碼 {view.reservation.booking_code} · {new Date(view.reservation.start_time).toLocaleString("zh-TW", { timeZone: "Asia/Taipei" })}</p>}
      </header>
      <p role="status" aria-atomic="true" className={notice || addWarning.notice ? NOTE : "sr-only"}>{notice || addWarning.notice}</p>
      <TabAddWarning guard={tabWarning} />
      <AddOutcomeWarning warning={addWarning.warning} busy={busy} onReload={() => {
        load(addWarning.warning === "committed_stale").then((loaded) => {
          if (loaded) { addWarning.refreshed(id); setError(""); setNotice(""); }
        }).catch((cause) => setError(thrownMessage(cause)));
      }} />
      {error && <p role="alert" className={ALERT}><AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-caramel-deeper" strokeWidth={1.75} />{error}</p>}
      {view && <OrderAddRecovery pending={recovery.pending} storageError={recovery.storageError} busy={busy} onCheck={(record) => void resolveAdd(record, false)} onCancel={(record) => void resolveAdd(record, true)} />}
      {menuError && <p role="status" className={NOTE}>{menuError}</p>}
      {!view && !error && <p className="text-ink-soft">載入中…</p>}
      {view && !view.order && <>
        <section className={CARD}>
          <h2 className="font-serif text-xl font-medium">訂位時先點的餐 <span className="font-sans text-sm font-normal text-ink-soft">還沒送到廚房</span></h2>
          {view.preorder?.requires_reconfirmation && <p className="mt-2 text-sm text-caramel-deeper">訂位內容曾變動，請確認餐點後儲存。</p>}
          {view.preorder?.reservation_preorder_items?.length ? <ul className="mt-3 space-y-1 text-body">
            {view.preorder.reservation_preorder_items.map((item) => <li key={item.id}>{item.item_name_snapshot} ×{item.quantity}{item.selected_options_snapshot?.length ? `（${item.selected_options_snapshot.map((option) => option.name).join("、")}）` : ""}</li>)}
          </ul> : <p className="mt-2 text-sm text-ink-soft">尚未選餐。</p>}
          <div className="mt-5 border-t border-ink/10 pt-4"><h3 className="mb-3 font-medium">店員調整預點內容</h3>
            <MenuPicker items={menu.filter((item) => item.preorder_eligible)} value={preItems} onChange={setPreItems} disabled={busy} />
            <textarea aria-label="預點餐備註" value={preNotes} onChange={(event) => setPreNotes(event.target.value)} maxLength={1000}
              className="mt-3 min-h-20 w-full rounded-xl bg-white p-3 ring-1 ring-ink/15 focus:outline-none focus:ring-2 focus:ring-caramel" placeholder="餐點備註" />
            {selectionProblem(menu, preItems) && <p role="alert" className="mt-2 text-sm text-caramel-deeper">{selectionProblem(menu, preItems)}</p>}
            <button disabled={busy || Boolean(selectionProblem(menu, preItems))} onClick={() => act("save_preorder", { items: preItems, notes: preNotes })}
              className={`mt-3 px-5 ${SECONDARY}`}>儲存餐點調整</button>
          </div>
        </section>
        <button disabled={busy || ["cancelled", "completed"].includes(view.reservation.status) || Boolean(view.preorder?.requires_reconfirmation)}
          onClick={() => act("check_in")} className={`min-h-14 w-full rounded-3xl px-4 text-lg shadow-cta ${PRIMARY}`}>
          確認客人到店，送入備餐清單
        </button>
      </>}
      {view?.order && <>
        <section className={CARD}>
          <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-serif text-xl font-medium">現場訂單</h2>
            <span className={`rounded-full bg-paper-deep px-3 py-0.5 text-sm font-medium ${view.order.paid_at ? "text-leaf" : "text-caramel-deeper"}`}>{view.order.paid_at ? "已結帳" : "未結帳"}</span></div>
          <p className="mt-1 text-caption text-ink-soft">每個品項全部出完後，按該項的「標記已出餐」。</p>
          <div className="mt-3 divide-y divide-ink/10">
            {(view.order.order_items ?? []).map((item: OrderItem) => <div key={item.id} className="py-3">
              <div className="flex items-start justify-between gap-3"><div><p className="text-body font-medium">{item.item_name} ×{item.quantity}</p>
                {item.selected_options?.length ? <p className="text-sm text-ink-soft">{item.selected_options.map((option) => option.name).join("、")}</p> : null}
                {item.special_notes && <p className="text-sm text-caramel-deeper">備註：{item.special_notes}</p>}</div>
                <span className="text-body font-medium tabular-nums">NT$ {(Number(item.unit_price) * item.quantity).toLocaleString()}</span></div>
              {item.served_at ? <p className="mt-2 inline-flex items-center gap-1.5 text-sm font-medium text-leaf"><Check className="h-4 w-4" strokeWidth={2.5} />已出餐</p> : <div className="mt-2 flex flex-wrap items-center gap-2">
                <input aria-label={`${item.item_name}數量`} type="number" min={1} max={99} value={quantities[item.id] ?? item.quantity}
                  onChange={(event) => setQuantities((current) => ({ ...current, [item.id]: Number(event.target.value) }))}
                  className="h-11 w-20 rounded-xl bg-white px-3 tabular-nums ring-1 ring-ink/15 focus:outline-none focus:ring-2 focus:ring-caramel" />
                <button disabled={busy || Boolean(view.order?.paid_at)} onClick={() => act("update_quantity", { item_id: item.id, quantity: quantities[item.id] })}
                  className={`px-4 ${SECONDARY}`}>改數量</button>
                <button disabled={busy || Boolean(view.order?.paid_at)} onClick={() => act("remove_item", { item_id: item.id })}
                  className={`px-4 text-caramel-deeper ${SECONDARY}`}>刪除</button>
                {item.menu_item_id && menu.some((choice) => choice.id === item.menu_item_id) && <button disabled={busy || Boolean(view.order?.paid_at)}
                  onClick={() => { setEditingItem(item.id); setEditItems([{ menu_item_id: item.menu_item_id!, quantity: item.quantity,
                    option_ids: ((item.selected_options ?? []) as Array<{ id?: string }>).map((option) => option.id).filter((option): option is string => Boolean(option)),
                    special_notes: item.special_notes ?? "" }]); }}
                  className={`px-4 ${SECONDARY}`}>修改選項</button>}
                <button disabled={busy} onClick={() => act("serve_item", { item_id: item.id })}
                  className="h-11 rounded-full bg-leaf px-4 text-sm font-medium text-white disabled:opacity-50">標記已出餐</button>
              </div>}
              {editingItem === item.id && item.menu_item_id && <div className="mt-3 rounded-2xl bg-paper p-3 ring-1 ring-ink/10">
                <MenuPicker items={menu.filter((choice) => choice.id === item.menu_item_id)} value={editItems} onChange={setEditItems} disabled={busy} />
                <div className="mt-3 flex gap-2"><button disabled={busy || editItems.length !== 1 || Boolean(selectionProblem(menu, editItems))} onClick={async () => {
                  if (await act("replace_item", { item_id: item.id, item: editItems[0] })) setEditingItem(null);
                }} className={`h-11 rounded-full px-5 text-sm ${PRIMARY}`}>儲存修改</button>
                  <button onClick={() => setEditingItem(null)} className={`px-4 ${SECONDARY}`}>取消</button></div>
              </div>}
            </div>)}
            {view.order.order_items?.length === 0 && <p className="py-4 text-sm text-ink-soft">尚無餐點，可從下方加入。</p>}
          </div>
          <div className="mt-1 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-paper px-4 py-3">
            <span className="font-serif text-lg font-medium">餐費 <span className="font-sans text-2xl text-caramel-deep tabular-nums">NT$ {Number(view.order.total_amount).toLocaleString()}</span></span>
            {/* 已離開且餐費 0 元：沒有東西可收，不給補記按鈕（#447 P2-2） */}
            {(view.order.paid_at || !(ENDED_STAY_STATUSES as readonly string[]).includes(view.reservation.status)
              || foodStillOwed(view.reservation.status, view.order.paid_at, view.order.total_amount))
              ? <button disabled={busy || Boolean(view.order.paid_at)} onClick={() => act("settle")}
                className="h-11 rounded-full bg-ink px-5 font-medium text-paper disabled:opacity-50">{view.order.paid_at ? "已結帳" : "記錄現場已結帳"}</button>
              : <span className="text-sm text-ink-soft">沒有餐費要收</span>}
          </div>
        </section>
        {!view.order.paid_at && <section className={CARD}><h2 className="mb-3 font-serif text-xl font-medium">現場追加餐點</h2>
          <MenuPicker items={menu} value={newItems} onChange={setNewItems} disabled={busy || addBlocked} />
          {selectionProblem(menu, newItems) && <p role="alert" className="mt-2 text-sm text-caramel-deeper">{selectionProblem(menu, newItems)}</p>}
          <button disabled={busy || addBlocked || newItems.length === 0 || Boolean(selectionProblem(menu, newItems))} onClick={addSelected}
            className={`mt-4 h-11 rounded-full px-5 ${PRIMARY}`}>加入訂單</button>
        </section>}
      </>}
    </div>
  </main>;
}

// 模板（DESIGN.md §4.1）：同 RoomCheckoutPanel
const CARD = "rounded-3xl bg-white p-5 shadow-card ring-1 ring-ink/5";
const PRIMARY = "bg-gradient-to-br from-caramel-deep to-caramel-deeper font-medium text-white disabled:opacity-50";
const SECONDARY = "h-11 rounded-full bg-white text-sm font-medium ring-1 ring-ink/15 hover:ring-caramel/50 disabled:opacity-50";
const NOTE = "rounded-xl bg-paper-deep px-3 py-2.5 text-sm text-ink";
const ALERT = "flex items-start gap-2 rounded-xl bg-white px-3 py-2.5 text-sm text-ink ring-1 ring-caramel-deeper/50";
