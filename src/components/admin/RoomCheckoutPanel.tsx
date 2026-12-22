"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { AlertCircle, Clock, Minus, Plus, Receipt, UtensilsCrossed, X } from "lucide-react";
import { friendlyMessage, responseError, thrownMessage } from "@/lib/friendly-error";
import { MenuPicker } from "@/components/MenuPicker";
import { selectionProblem } from "@/lib/option-sets";
import type { DraftItemInput } from "@/lib/reservation-preorder";
import type { MenuCategory, MenuItem, Order, OrderItem, ReservationStatus } from "@/types";
import { CategoryRail, type RailCategory } from "@/components/warm/CategoryRail";
import { ItemCardGrid, type MenuCard } from "@/components/warm/ItemCardGrid";
import { StatusMark } from "@/components/warm/StatusLegend";
import { amount } from "@/lib/warm-ui";
import { EXTEND_STEPS_MINUTES, addMinutes, foodStillOwed, newEndProblem, overtimeSettledEnd, resolveClockNear, type CheckoutBill } from "@/lib/room-checkout";
import { fmtClock, minutesText } from "@/components/admin/RoomFloor3D";
import { PAYMENT_METHODS, STALE_END_TIME, type PaymentMethod } from "@/lib/room-settlement";
import { hasRefreshedOrder, useOrderAddRecovery, type PendingOrderAdd } from "@/lib/use-order-add-recovery";
import { OrderAddRecovery } from "@/components/admin/OrderAddRecovery";
import { useAddOutcomeWarning } from "@/lib/use-add-outcome-warning";
import { AddOutcomeWarning } from "@/components/admin/AddOutcomeWarning";
import { useTabAddWarning } from "@/lib/use-tab-add-warning";
import { TabAddWarning } from "@/components/admin/TabAddWarning";
import { fetchWithTimeout, readJsonWithTimeout } from "@/lib/fetch-with-timeout";

type View = {
  reservation: { customer_name: string; booking_code: string; start_time: string; status: string; guest_count?: number | null };
  preorder: { requires_reconfirmation: boolean } | null;
  order: Order | null;
  /** 結帳紀錄（#444）已上線：結帳要選付款方式，可打折 */
  settlementsReady?: boolean;
  billing: { start_time: string; end_time: string; status: string; total_price: number | null; is_deposit_paid: boolean;
    next_start: string | null; bill: CheckoutBill | null };
};

function isPanelView(value: unknown): value is View {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  if (!v.reservation || typeof v.reservation !== "object" || !v.billing || typeof v.billing !== "object") return false;
  const reservation = v.reservation as Record<string, unknown>;
  const billing = v.billing as Record<string, unknown>;
  const time = (x: unknown) => typeof x === "string" && Number.isFinite(Date.parse(x));
  if (typeof reservation.customer_name !== "string" ||
      (reservation.booking_code !== null && typeof reservation.booking_code !== "string") ||
      !time(billing.start_time) || !time(billing.end_time) || typeof billing.status !== "string" ||
      (billing.total_price !== null && (typeof billing.total_price !== "number" || !Number.isFinite(billing.total_price))) ||
      typeof billing.is_deposit_paid !== "boolean" || (billing.next_start !== null && !time(billing.next_start))) return false;
  if (billing.bill !== null) {
    if (!billing.bill || typeof billing.bill !== "object") return false;
    const bill = billing.bill as Record<string, unknown>;
    if (!["hours", "hourlyRate", "roomFee", "foodTotal", "depositCredit", "due", "refund"].every((key) => typeof bill[key] === "number" && Number.isFinite(bill[key])) ||
        !["bookedRoomFee", "extensionFee"].every((key) => bill[key] === null || (typeof bill[key] === "number" && Number.isFinite(bill[key]))) ||
        typeof bill.isWeekend !== "boolean" || typeof bill.foodSettled !== "boolean") return false;
  }
  if (v.order !== null) {
    if (!v.order || typeof v.order !== "object") return false;
    const order = v.order as Record<string, unknown>;
    if (typeof order.id !== "string" || (order.paid_at !== null && !time(order.paid_at)) || !Array.isArray(order.order_items) || order.order_items.some((item: unknown) => {
      if (!item || typeof item !== "object") return true;
      const row = item as Record<string, unknown>;
      return typeof row.id !== "string" || typeof row.item_name !== "string" || typeof row.quantity !== "number" || !Number.isFinite(row.quantity) ||
        (typeof row.unit_price !== "number" && typeof row.unit_price !== "string") || !Number.isFinite(Number(row.unit_price)) ||
        (row.selected_options != null && (!Array.isArray(row.selected_options) || row.selected_options.some((option: unknown) =>
          !option || typeof option !== "object" || typeof (option as Record<string, unknown>).name !== "string")));
    })) return false;
  }
  return true;
}

const money = (n: number) => `NT$ ${Math.round(n).toLocaleString()}`;
const durationText = (hours: number) => {
  const minutes = Math.round(hours * 60);
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h && m ? `${h} 小時 ${m} 分` : h ? `${h} 小時` : `${m} 分`;
};

/** 現場結帳面板：調整結束時間、快速點餐、包廂費＋餐費−訂金＝應收。 */
export function RoomCheckoutPanel({ reservationId, roomName, branchId, nowMs, onClose, onChanged }: {
  reservationId: string;
  roomName: string;
  branchId: string;
  nowMs: number;
  onClose: () => void;
  onChanged: () => void;
}) {
  const [view, setView] = useState<View | null>(null);
  const [menu, setMenu] = useState<MenuItem[]>([]);
  const [categories, setCategories] = useState<MenuCategory[]>([]);
  const [category, setCategory] = useState<string>("all");
  const [picking, setPicking] = useState<DraftItemInput[] | null>(null);
  const [customEnd, setCustomEnd] = useState("");
  const [confirmCheckout, setConfirmCheckout] = useState(false);
  const [method, setMethod] = useState<PaymentMethod>("cash");
  const [discount, setDiscount] = useState("");
  const [discountReason, setDiscountReason] = useState("");
  const [busy, setBusy] = useState(false);
  // State updates render asynchronously; guard synchronous repeat clicks too.
  const mutationInFlight = useRef(false);
  const [error, setError] = useState("");
  /** 第一次載入就失敗：沒有畫面可顯示，要給「重試」而不是一直顯示載入中 */
  const [loadFailed, setLoadFailed] = useState("");
  const [menuState, setMenuState] = useState<"loading" | "ready" | "error">("loading");
  const api = `/api/admin/reservation-orders/${encodeURIComponent(reservationId)}`;
  const tabWarning = useTabAddWarning();
  const addWarning = useAddOutcomeWarning(reservationId, tabWarning);
  const recovery = useOrderAddRecovery(reservationId);
  // An add whose result is unknown keeps its key; no new add until it is checked or safely canceled.
  const addBlocked = !recovery.ready || Boolean(recovery.storageError) || recovery.pending.length > 0;
  const mounted = useRef(false);
  const identity = useRef({ value: reservationId, branch: branchId, generation: 0 });
  if (identity.current.value !== reservationId || identity.current.branch !== branchId) {
    identity.current = { value: reservationId, branch: branchId, generation: identity.current.generation + 1 };
  }
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  // 目前顯示的是哪一組：切換組別後，舊組晚回來的回應一律丟掉，避免畫面是 A 組、按鈕卻送到 B 組
  const currentApi = useRef(api);
  currentApi.current = api;
  // 每次請求一個遞增編號：A→B→A 切回來時，A 的舊請求端點相同，只比端點擋不住
  const requestGen = useRef(0);

  const load = useCallback(async (requireOrder = false): Promise<boolean> => {
    const requested = api;
    const gen = ++requestGen.current;
    const response = await fetchWithTimeout(requested, { credentials: "include", cache: "no-store" });
    // 逾時等情況回的是網頁不是 JSON：一樣要變成看得懂的錯誤
    const data: unknown = response.ok ? await readJsonWithTimeout<unknown>(response) : null;
    if (currentApi.current !== requested || gen !== requestGen.current) return false;
    if (!response.ok) throw new Error(await responseError(response));
    if (!isPanelView(data) || (requireOrder && !hasRefreshedOrder(data.order, reservationId))) throw new Error("訂單資料不完整，請重新載入");
    setView(data);
    setLoadFailed("");
    setCustomEnd(fmtClock(data.billing.end_time));
    return true;
  }, [api, reservationId]);

  const firstLoad = useCallback(() => {
    setLoadFailed("");
    const version = identity.current.generation;
    load().catch((cause) => {
      if (mounted.current && identity.current.generation === version) setLoadFailed(thrownMessage(cause, "這組的資料載入失敗"));
    });
  }, [load]);

  useEffect(() => {
    setView(null); setError(""); setPicking(null); setConfirmCheckout(false);
    setMethod("cash"); setDiscount(""); setDiscountReason("");
    firstLoad();
  }, [firstLoad]);

  const menuSeq = useRef(0);
  const loadMenu = useCallback(() => {
    const seq = ++menuSeq.current;
    setMenuState("loading");
    fetch(`/api/menu?branchId=${encodeURIComponent(branchId)}`)
      .then(async (response) => {
        if (!response.ok) throw new Error(await responseError(response));
        return response.json() as Promise<{ items?: MenuItem[]; categories?: MenuCategory[] }>;
      })
      .then((data) => {
        if (seq !== menuSeq.current) return;
        setMenu((data.items ?? []).filter((item) => item.is_available));
        setCategories(data.categories ?? []);
        setMenuState("ready");
      })
      // 菜單讀不到時不能假裝「這一類沒有東西」：顯示錯誤並可重試
      .catch(() => { if (seq === menuSeq.current) setMenuState("error"); });
  }, [branchId]);

  useEffect(() => { loadMenu(); }, [loadMenu]);

  async function act(action: string, extra: Record<string, unknown> = {}) {
    if (mutationInFlight.current) return false;
    const operationGeneration = identity.current.generation;
    let tabOperation: ReturnType<typeof tabWarning.begin> = null;
    if (action === "add_items") {
      if (addBlocked) return false;
      const tabMessage = tabWarning.confirmationMessage();
      if (!addWarning.confirmBeforeAdd(reservationId, tabMessage)) return false;
      tabOperation = tabWarning.begin();
      if (!tabOperation && !tabMessage.includes("無法保存分頁提醒") && !window.confirm("本次無法保存分頁提醒；關閉或重新整理後提示可能消失。你仍要送出嗎？")) return false;
    }
    mutationInFlight.current = true;
    setBusy(true); setError("");
    const requested = api;
    const gen = ++requestGen.current;
    let committed = false;
    try {
      let data: Record<string, unknown>;
      if (action === "add_items") {
        const outcome = await recovery.begin(extra.items as DraftItemInput[], tabOperation?.operation);
        if (outcome.kind !== "committed") {
          tabWarning.mark(tabOperation, outcome.kind);
          if (outcome.kind === "unknown") addWarning.mark(reservationId, "unknown", outcome.requestKey);
          if (currentApi.current === requested) setError(outcome.message);
          return false;
        }
        committed = true;
        tabWarning.mark(tabOperation, "committed");
        data = outcome.data;
      } else {
        const response = await fetch(requested, { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action, ...extra }) });
        data = await response.json();
        if (action === "extend" && response.status === 409 && data?.code === STALE_END_TIME.code) {
          // Replace the stale time and bill together. Never replay a relative time change.
          if (!mounted.current || identity.current.generation !== operationGeneration || gen !== requestGen.current) return false;
          setView(null);
          setConfirmCheckout(false);
          setError("結束時間已變更，這次調整未套用。請核對最新時段和帳單，再決定是否調整。");
          firstLoad();
          onChanged();
          return false;
        }
        if (!response.ok) throw new Error(friendlyMessage(typeof data.error === "string" ? data.error : undefined, response.status));
      }
      // 回應已帶最新資料：直接套用。動作已成功，就不要因為之後的重新整理失敗而回報失敗（避免重按而重複加點）。
      if (currentApi.current !== requested || gen !== requestGen.current) { onChanged(); return true; }
      // Never merge an add response into a full view: reload and validate it.
      if (action === "add_items") {
        addWarning.mark(reservationId, "committed_stale");
        await load(true).then((loaded) => {
          if (loaded && mounted.current && identity.current.generation === operationGeneration) {
            addWarning.refreshed(reservationId);
            tabWarning.acknowledgeRefreshed(tabOperation);
          }
        }).catch(() => undefined);
      } else if (data?.billing && data?.order) {
        setView((previous) => previous ? { ...previous, ...(data as Partial<View>) } : previous);
        setCustomEnd(fmtClock((data as View).billing.end_time));
      } else await load(addWarning.warning === "committed_stale").catch(() => undefined);
      onChanged();
      return true;
    } catch (cause) {
      const detail = thrownMessage(cause);
      if (action === "add_items") {
        if (!committed) tabWarning.mark(tabOperation, "unknown");
        addWarning.mark(reservationId, committed ? "committed_stale" : "unknown", tabOperation?.operation);
      }
      if (currentApi.current === requested) setError(detail);
      return false;
    }
    finally { mutationInFlight.current = false; setBusy(false); }
  }

  async function resolveAdd(record: PendingOrderAdd, cancel: boolean) {
    if (mutationInFlight.current) return;
    if (cancel && !window.confirm("若這筆加點尚未完成，系統會阻止原請求繼續寫入；若已完成，系統會顯示已完成，請先核對訂單。確定繼續？")) return;
    mutationInFlight.current = true;
    const generation = identity.current.generation;
    const stillViewing = () => mounted.current && identity.current.generation === generation && currentApi.current === api;
    setBusy(true); setError("");
    try {
      const state = await (cancel ? recovery.cancel(record) : recovery.check(record));
      await addWarning.refreshReceipt(record, state, { stillViewing, load, clearSelection: () => setPicking(null) });
      onChanged();
    } catch (cause) { if (stillViewing()) setError(thrownMessage(cause, "加點結果仍未確認，請稍後再試。")); }
    finally { mutationInFlight.current = false; setBusy(false); }
  }

  const shown = useMemo(() => menu.filter((item) => category === "all" || item.category_id === category), [menu, category]);
  const order = view?.order ?? null;
  const billing = view?.billing;
  const bill = billing?.bill ?? null;
  const paid = Boolean(order?.paid_at);
  const checkedIn = billing?.status === "checked_in";
  // 延長只看客人是否還在包廂（餐費先結過也能延長，伺服器同樣只檢查 checked_in）
  const canEditTime = checkedIn && !busy;
  const roomSettled = billing?.status === "completed";
  // 報到後被取消的組：不收包廂費，只剩餐費要補記
  const stayCancelled = billing?.status === "cancelled" || billing?.status === "no_show";
  const ready = Boolean(view?.settlementsReady);
  const discountAmount = ready && /^\d+$/.test(discount) ? Number(discount) : 0;
  const collect = bill ? Math.max(0, bill.due - discountAmount) : 0;
  const payment = ready ? { payment_method: method } : {};
  const discountProblem = discountAmount > 0 && !discountReason.trim() ? "打折要填原因"
    : bill && discountAmount > bill.due ? "折扣不能比要收的多" : "";
  const minutesLeft = billing ? Math.floor((new Date(billing.end_time).getTime() - nowMs) / 60_000) : null;
  const settleEnd = billing && checkedIn ? overtimeSettledEnd(billing.end_time, nowMs) : null;

  function endProblem(candidate: string) {
    return billing ? newEndProblem(billing.start_time, candidate, billing.next_start) : "載入中";
  }
  function setEnd(candidate: string) {
    const problem = endProblem(candidate);
    if (problem) { setError(problem); return; }
    if (billing) void act("extend", { end_time: candidate, expected_end_time: billing.end_time });
  }
  function customEndIso() {
    return billing ? resolveClockNear(customEnd, billing.end_time) : null;
  }

  function tapItem(item: MenuItem) {
    if (item.options?.length) { setPicking([{ menu_item_id: item.id, quantity: 1, option_ids: [], special_notes: "" }]); return; }
    void act("add_items", { items: [{ menu_item_id: item.id, quantity: 1, option_ids: [], special_notes: "" }] });
  }

  const orderedCount = (menuId: string) => (order?.order_items ?? []).reduce((sum, line) => sum + (line.menu_item_id === menuId ? line.quantity : 0), 0);
  const railCategories: RailCategory[] = [{ id: "all", name: "全部", count: menu.length },
    ...categories.map((cat) => ({ id: cat.id, name: cat.name, count: menu.filter((item) => item.category_id === cat.id).length }))];
  const cards: MenuCard[] = shown.map((item) => ({ id: item.id, name: item.name, price: Number(item.price), categoryId: item.category_id ?? "",
    imageUrl: item.image_url, ordered: orderedCount(item.id), choices: Boolean(item.options?.length) }));

  return (
    <aside className="flex h-full flex-col bg-paper text-ink" aria-label={`${roomName} 結帳面板`}>
      <header className="flex items-start justify-between gap-3 border-b border-oak/60 px-5 py-3">
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-caption text-ink-soft">
            <span className="tracking-widest">{roomName}</span>
            {billing && <StatusMark status={billing.status as ReservationStatus} depositPaid={billing.is_deposit_paid} />}
          </p>
          <h2 className="truncate font-serif text-xl font-medium">{view ? view.reservation.customer_name : loadFailed ? "載入失敗" : "載入中…"}</h2>
          {view && <p className="text-sm text-ink-soft">
            {view.reservation.guest_count ? `${view.reservation.guest_count} 位 · ` : ""}訂位代號 {view.reservation.booking_code}
          </p>}
        </div>
        <button type="button" onClick={() => { if (!mutationInFlight.current || window.confirm("關閉面板不會取消正在送出的操作，操作仍可能完成。確定關閉？")) onClose(); }} aria-label="關閉" className="flex h-11 w-11 items-center justify-center rounded-full hover:bg-paper-deep">
          <X className="h-5 w-5" strokeWidth={1.5} />
        </button>
      </header>

      <div className="flex-1 space-y-3 overflow-y-auto px-5 py-3">
        {addWarning.notice && <p role="status" aria-atomic="true" className={NOTE}>{addWarning.notice}</p>}
        <TabAddWarning guard={tabWarning} />
        <AddOutcomeWarning warning={addWarning.warning} busy={busy} onReload={() => {
          load(addWarning.warning === "committed_stale").then((loaded) => {
            if (loaded) { addWarning.refreshed(reservationId); setError(""); }
          }).catch((cause) => setError(thrownMessage(cause)));
        }} />
        {error && <p role="alert" className={ALERT}><AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-brick" strokeWidth={1.75} />{error}</p>}
        {view && <OrderAddRecovery pending={recovery.pending} storageError={recovery.storageError} busy={busy} onCheck={(record) => void resolveAdd(record, false)} onCancel={(record) => void resolveAdd(record, true)} />}
        {!view && loadFailed && <div role="alert" className="rounded-2xl bg-white p-4 text-sm ring-1 ring-brick/40">
          <p className="flex items-start gap-2"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-brick" strokeWidth={1.75} />{loadFailed}</p>
          <button type="button" onClick={firstLoad} className="mt-3 h-11 rounded-full bg-ink px-5 font-medium text-paper">重試</button>
        </div>}
        {!view && !loadFailed && <p className="py-10 text-center text-sm text-ink-soft">載入中…</p>}

        {billing && <section aria-labelledby="time-heading" className={CARD}>
          <div className="flex items-center justify-between gap-2">
            <h3 id="time-heading" className="flex items-center gap-2 font-serif text-xl font-medium"><Clock className="h-4 w-4 text-caramel-deep" strokeWidth={1.5} />時間</h3>
            {checkedIn && minutesLeft !== null && <span className={`rounded-full bg-paper-deep px-2.5 py-0.5 text-xs font-medium ${minutesLeft < 0 ? "text-caramel-deeper ring-1 ring-caramel/50" : "text-leaf"}`}>{minutesText(minutesLeft)}</span>}
          </div>
          <p className="mt-1 text-2xl font-medium tabular-nums">{fmtClock(billing.start_time)} – {fmtClock(billing.end_time)}</p>
          <p className="mt-1 text-caption text-ink-soft">{billing.next_start ? `下一組客人 ${fmtClock(billing.next_start)} 進場，最多延到這時候` : "這間今天後面沒有客人，可以放心延長"}</p>
          {checkedIn ? <>
            <div className="mt-2 grid grid-cols-4 gap-2">
              <TimeButton label={`−${EXTEND_STEPS_MINUTES[0]}分`} disabled={!canEditTime || Boolean(endProblem(addMinutes(billing.end_time, -EXTEND_STEPS_MINUTES[0])))}
                onClick={() => setEnd(addMinutes(billing.end_time, -EXTEND_STEPS_MINUTES[0]))} />
              {EXTEND_STEPS_MINUTES.map((step) => <TimeButton key={step} primary label={`+${step >= 60 ? `${step / 60}小時` : `${step}分`}`}
                disabled={!canEditTime || Boolean(endProblem(addMinutes(billing.end_time, step)))} onClick={() => setEnd(addMinutes(billing.end_time, step))} />)}
              <TimeButton label="超時補收" disabled={!canEditTime || !settleEnd || Boolean(settleEnd && endProblem(settleEnd))}
                onClick={() => settleEnd && setEnd(settleEnd)} />
            </div>
            <div className="mt-2 flex items-center gap-2">
              <label className="text-sm text-ink-soft" htmlFor="custom-end">結束時間改成</label>
              <input id="custom-end" type="time" step={300} value={customEnd} onChange={(event) => setCustomEnd(event.target.value)} disabled={!canEditTime}
                className="h-11 rounded-xl bg-white px-3 tabular-nums ring-1 ring-ink/15 focus:outline-none focus:ring-2 focus:ring-caramel" />
              <button type="button" disabled={!canEditTime || !customEndIso()} onClick={() => { const iso = customEndIso(); if (iso) setEnd(iso); }}
                className={`${SECONDARY} px-4 disabled:opacity-40`}>確定</button>
            </div>
          </> : <p className="mt-3 text-sm text-ink-soft">{billing.status === "completed" ? "這組已經結帳了。" : "客人到了以後，才能點餐、延長時間和結帳。"}</p>}
        </section>}

        {view && billing && (order ? ["pending", "confirmed"] : ["pending", "confirmed", "checked_in"]).includes(billing.status) && <section className="rounded-3xl bg-paper-deep/70 p-5 ring-1 ring-caramel/30">
          <p className="text-body text-ink">{view.preorder?.requires_reconfirmation ? "這組的預約改過，請先打開「看預點的餐」確認一下餐點。"
            : checkedIn ? "這組已經報到，但還沒開點餐單。按下去就可以開始點餐、結帳。" : "客人到了嗎？按下去之後，他們先點好的餐會通知廚房準備。"}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" disabled={busy || Boolean(view.preorder?.requires_reconfirmation)} onClick={() => act("check_in")}
              className={`${PRIMARY} h-11 rounded-full px-5`}>{checkedIn ? "開始點餐" : "客人到了"}</button>
            <Link href={`/admin/reservation-orders/${encodeURIComponent(reservationId)}`} className={`${SECONDARY} flex items-center px-4`}>看預點的餐</Link>
          </div>
        </section>}

        {order && <section aria-labelledby="order-heading" className={CARD}>
          <h3 id="order-heading" className="flex items-center gap-2 font-serif text-xl font-medium"><UtensilsCrossed className="h-4 w-4 text-caramel-deep" strokeWidth={1.5} />這組點的餐</h3>
          {(order.order_items ?? []).length === 0 && <p className="mt-2 text-sm text-ink-soft">還沒點餐，點下面的品項就會加進來。</p>}
          <ul className="mt-1 divide-y divide-ink/10">
            {(order.order_items ?? []).map((item: OrderItem) => <li key={item.id} className="flex items-center gap-2 py-1.5">
              <div className="min-w-0 flex-1">
                <p className="truncate text-body font-medium">{item.item_name}</p>
                <p className="truncate text-caption text-ink-soft">
                  {item.selected_options?.length ? `${item.selected_options.map((option) => option.name).join("、")} · ` : ""}
                  {item.served_at ? <span className="text-leaf">已送</span> : "還沒送"}
                </p>
              </div>
              {item.served_at || paid || !checkedIn ? <span className="w-28 text-center text-body tabular-nums">×{item.quantity}</span> : <div className="flex items-center">
                <button type="button" aria-label={`${item.item_name}減一`} disabled={busy}
                  onClick={() => item.quantity <= 1 ? act("remove_item", { item_id: item.id }) : act("update_quantity", { item_id: item.id, quantity: item.quantity - 1 })}
                  className={QTY}><Minus className="h-4 w-4" /></button>
                <span className="w-7 text-center text-body tabular-nums">{item.quantity}</span>
                <button type="button" aria-label={`${item.item_name}加一`} disabled={busy || item.quantity >= 99}
                  onClick={() => act("update_quantity", { item_id: item.id, quantity: item.quantity + 1 })}
                  className={QTY}><Plus className="h-4 w-4" /></button>
              </div>}
              <span className="w-16 text-right text-body tabular-nums">{amount(Number(item.unit_price) * item.quantity)}</span>
              {!item.served_at && (checkedIn || roomSettled || stayCancelled) && <button type="button" disabled={busy} onClick={() => act("serve_item", { item_id: item.id })}
                className="h-11 rounded-full bg-leaf px-3 text-sm font-medium text-white disabled:opacity-40">送了</button>}
            </li>)}
          </ul>

          {!paid && checkedIn && <div className="mt-4 space-y-3 border-t border-ink/10 pt-4">
            {menuState === "ready" && menu.length > 0 && <CategoryRail row categories={railCategories} value={category} onChange={setCategory} />}
            {menuState === "error" ? <div role="alert" className={ALERT}>
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-brick" strokeWidth={1.75} />
              <span className="flex-1">菜單載入失敗，暫時不能加點。</span>
              <button type="button" onClick={loadMenu} className={`${SECONDARY} px-4`}>重試</button>
            </div> : menuState === "loading" ? <p className="text-sm text-ink-soft">菜單載入中…</p>
            : menu.length === 0 ? <p className="text-sm text-ink-soft">這間分店還沒有可以點的品項，請先到「菜單」新增。</p>
            : picking ? <div className="rounded-2xl bg-paper p-3 ring-1 ring-ink/10">
              <MenuPicker items={menu.filter((item) => item.id === picking[0]?.menu_item_id)} value={picking} onChange={setPicking} disabled={busy || addBlocked} />
              {selectionProblem(menu, picking) && <p role="alert" className="mt-2 text-sm text-brick">{selectionProblem(menu, picking)}</p>}
              <div className="mt-3 flex gap-2">
                <button type="button" disabled={busy || addBlocked || picking.length !== 1 || Boolean(selectionProblem(menu, picking))}
                  onClick={async () => { if (await act("add_items", { items: picking })) setPicking(null); }}
                  className={`${PRIMARY} h-11 rounded-full px-5`}>{busy ? "送出中…" : "加入"}</button>
                <button type="button" disabled={busy} onClick={() => setPicking(null)} className={`${SECONDARY} px-4 disabled:opacity-50`}>取消</button>
              </div>
            </div> : <ItemCardGrid items={cards} label="菜單" disabled={busy || addBlocked} onPick={(card) => {
              const item = menu.find((choice) => choice.id === card.id);
              if (item) tapItem(item);
            }} />}
          </div>}
        </section>}
      </div>

      {bill && order && <footer className="sticky-bottom-safe border-t border-ink/10 bg-white px-5 py-3">
        <dl className="space-y-0.5 text-sm">
          <Row label={bill.bookedRoomFee != null && bill.extensionFee
            ? `包廂費（預約 ${money(bill.bookedRoomFee)}，${bill.extensionFee > 0 ? "延長" : "提早離開"} ${bill.extensionFee > 0 ? "+" : "−"} ${money(Math.abs(bill.extensionFee))}，用了 ${durationText(bill.hours)}）`
            : `包廂費（${bill.isWeekend ? "假日" : "平日"}每小時 ${money(bill.hourlyRate)}，用了 ${durationText(bill.hours)}）`} value={money(bill.roomFee)} />
          <Row label={bill.foodSettled ? "餐費（之前已經收過）" : "餐費"} value={bill.foodSettled ? `${money(bill.foodTotal)} ✓` : money(bill.foodTotal)} />
          {bill.depositCredit > 0 && <Row label="已付訂金" value={`− ${money(bill.depositCredit)}`} />}
        </dl>
        <div className="mt-1.5 flex items-center justify-between gap-2 rounded-2xl bg-paper px-4 py-1">
          <span className="flex items-center gap-1.5 font-serif text-lg font-medium"><Receipt className="h-4 w-4 text-caramel-deep" strokeWidth={1.5} />{roomSettled && paid ? "已經收了" : roomSettled ? "包廂已結帳" : stayCancelled ? "已取消，只收餐費" : "這組要收"}</span>
          <strong className="text-3xl font-medium text-caramel-deep tabular-nums sm:text-4xl">{money((stayCancelled || roomSettled) && !paid ? bill.foodTotal : stayCancelled ? 0 : bill.due)}</strong>
        </div>
        {bill.refund > 0 && !stayCancelled && !roomSettled && <p className={`mt-2 ${NOTE}`}>
          時間縮短了，訂金比要收的多：結帳時要退客人 <strong className="font-medium tabular-nums">{money(bill.refund)}</strong>。</p>}
        {billing?.total_price != null && billing.total_price !== bill.roomFee && <p className="mt-1 text-xs text-ink-soft">預約時是 {money(billing.total_price)}，{bill.roomFee > billing.total_price ? "多出來的是延長的時間" : "少掉的是提早結束扣減的時間"}</p>}
        {/* 餐費 0 元沒有東西可補記（#447 P2-2） */}
        {foodStillOwed(billing?.status, order.paid_at, bill.foodTotal) && <div className={`mt-3 ${NOTE}`}>
          {stayCancelled ? "這組已經取消" : "這組已經結束"}，但餐費 {money(bill.foodTotal)} 還沒記收款。
          {ready && <MethodPicker value={method} onChange={setMethod} />}
          <button type="button" disabled={busy} onClick={() => act("settle", payment)}
            className="mt-2 block h-11 w-full rounded-full bg-ink font-medium text-paper disabled:opacity-50">收到餐費 {money(bill.foodTotal)}，補記</button>
        </div>}
        {!roomSettled && !stayCancelled && (confirmCheckout ? <div className="mt-3 space-y-2">
          {ready && (collect > 0 || bill.refund > 0) && <MethodPicker value={method} onChange={setMethod} label={bill.refund > 0 ? "怎麼退" : "怎麼收"} />}
          {ready && bill.due > 0 && <details className="rounded-xl px-3 py-1 text-sm ring-1 ring-ink/10">
            <summary className="cursor-pointer py-2 text-ink-soft">打折（只有老闆或店長可以）</summary>
            <div className="mt-2 grid grid-cols-[7rem_1fr] gap-2">
              <input inputMode="numeric" value={discount} onChange={(e) => setDiscount(e.target.value.replace(/\D/g, ""))} placeholder="折多少"
                aria-label="折扣金額" className={`${FIELD} tabular-nums`} />
              <input value={discountReason} onChange={(e) => setDiscountReason(e.target.value)} placeholder="原因（必填）"
                aria-label="折扣原因" className={FIELD} />
            </div>
            {discountProblem && <p className="mt-1 text-xs text-brick">{discountProblem}</p>}
          </details>}
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={() => setConfirmCheckout(false)} className={`${SECONDARY} h-12 rounded-2xl text-base`}>再等等</button>
            <button type="button" disabled={busy || Boolean(discountProblem)} onClick={async () => {
              const ok = await act("checkout", { expected_due: bill.due, expected_refund: bill.refund, ...payment,
                ...(discountAmount > 0 ? { discount_amount: discountAmount, discount_reason: discountReason.trim() } : {}) });
              if (ok) setConfirmCheckout(false); else void load().catch(() => undefined);
            }}
              className={`${PRIMARY} h-12 rounded-2xl text-base shadow-cta`}>{bill.refund > 0 ? `已退客人 ${money(bill.refund)}，結帳` : `確定收到 ${money(collect)}`}</button>
          </div>
        </div> : <button type="button" disabled={busy || !checkedIn} onClick={() => setConfirmCheckout(true)}
          className={`${PRIMARY} mt-2 h-12 w-full rounded-3xl text-lg shadow-cta transition-transform duration-150 active:scale-[0.985]`}>
          收好錢了，結帳
        </button>)}
      </footer>}
    </aside>
  );
}

// 模板（DESIGN.md §4.1）：白卡、焦糖主按鈕、白底細框次按鈕；提醒＝紙色底，錯誤＝焦糖框＋圖示（不用紅色）
const CARD = "rounded-3xl bg-white p-4 shadow-card ring-1 ring-ink/5";
const PRIMARY = "bg-gradient-to-br from-caramel-deep to-caramel-deeper font-medium text-white disabled:opacity-50";
const SECONDARY = "h-11 rounded-full bg-white text-sm font-medium text-ink ring-1 ring-ink/15 hover:ring-caramel/50";
const QTY = "flex h-11 w-11 items-center justify-center rounded-full bg-white ring-1 ring-ink/15 disabled:opacity-40";
const FIELD = "h-11 rounded-xl bg-white px-3 ring-1 ring-ink/15 focus:outline-none focus:ring-2 focus:ring-caramel";
const NOTE = "rounded-xl bg-paper-deep px-3 py-2.5 text-sm text-ink";
const ALERT = "flex items-start gap-2 rounded-xl bg-white px-3 py-2.5 text-sm text-ink ring-1 ring-brick/40";

function MethodPicker({ value, onChange, label = "怎麼收" }: { value: PaymentMethod; onChange: (value: PaymentMethod) => void; label?: string }) {
  return <div role="radiogroup" aria-label={label} className="mt-2 flex flex-wrap items-center gap-1.5 text-sm">
    <span className="text-ink-soft">{label}</span>
    {PAYMENT_METHODS.map((option) => <button key={option.value} type="button" role="radio" aria-checked={value === option.value}
      onClick={() => onChange(option.value)}
      className={`h-11 rounded-full px-4 ${value === option.value ? "bg-caramel-deep font-medium text-white" : "bg-white ring-1 ring-ink/15"}`}>{option.label}</button>)}
  </div>;
}

function Row({ label, value }: { label: string; value: string }) {
  return <div className="flex justify-between gap-3"><dt className="text-ink-soft">{label}</dt><dd className="whitespace-nowrap tabular-nums">{value}</dd></div>;
}

function TimeButton({ label, onClick, disabled, primary = false }: { label: string; onClick: () => void; disabled?: boolean; primary?: boolean }) {
  return <button type="button" onClick={onClick} disabled={disabled}
    className={`h-12 rounded-2xl text-body font-medium transition-transform duration-150 active:scale-[0.97] disabled:opacity-35 ${primary ? "bg-caramel-deep text-white" : "bg-white text-ink ring-1 ring-ink/15"}`}>{label}</button>;
}
