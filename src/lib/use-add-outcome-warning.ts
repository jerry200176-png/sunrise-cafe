"use client";

import { useRef, useState } from "react";
import type { PendingOrderAdd, Resolution } from "@/lib/use-order-add-recovery";
import type { useTabAddWarning } from "@/lib/use-tab-add-warning";

export type AddWarning = "unknown" | "committed_stale" | "canceled_stale";
type Tab = ReturnType<typeof useTabAddWarning>;
type Reminder = {
  warning?: AddWarning;
  key?: string;
  receipt?: Resolution;
  operation?: ReturnType<Tab["begin"]>;
};

const confirmations: Record<AddWarning, string> = {
  unknown: "上次加點結果仍未確認，原請求可能稍後完成。請先核對訂單並與同事確認。你已了解可能重複，仍要繼續加點嗎？",
  committed_stale: "上次加點已完成，但畫面未更新。請先重新載入並核對訂單。你已核對並要繼續加點嗎？",
  canceled_stale: "上次加點已安全取消，但畫面未更新。請先核對訂單。你仍要加點嗎？",
};

function receiptMessage(record?: Reminder) {
  if (record?.warning || !record?.receipt) return "";
  return record.receipt === "committed" ? "這筆加點已完成，請確認訂單。" : "尚未完成的加點已安全取消，可重新選餐。";
}

/** An in-memory reminder only; this is not an idempotency mechanism. */
export function useAddOutcomeWarning(id: string, tab: Tab) {
  const records = useRef(new Map<string, Reminder>());
  const [, render] = useState(0);
  const visible = records.current.get(id);
  function mark(reservationId: string, warning: AddWarning, key?: string) {
    // A later operation cannot settle an earlier unknown request.
    if (records.current.get(reservationId)?.warning === "unknown") return;
    records.current.set(reservationId, { warning, key });
    render((n) => n + 1);
  }
  async function refreshReceipt(record: PendingOrderAdd, receipt: Resolution, view: {
    stillViewing: () => boolean;
    clearSelection: () => void;
    load: (requireOrder: boolean) => Promise<boolean>;
  }) {
    if (record.reservationId !== id) return;
    const operation = tab.receipt(record.key, receipt);
    if (!view.stillViewing()) return;
    const previous = records.current.get(id);
    const unrelated = previous?.warning === "unknown" && previous.key !== record.key;
    if (!unrelated) {
      records.current.set(id, {
        key: record.key, receipt, operation,
        warning: receipt === "committed" ? "committed_stale" : "canceled_stale",
      });
      render((n) => n + 1);
    }
    if (receipt === "committed") view.clearSelection();
    const loaded = await view.load(receipt === "committed").catch(() => false);
    if (loaded && view.stillViewing()) refreshed(id, record.key);
  }
  function confirmBeforeAdd(reservationId: string, tabWarning = "") {
    const record = records.current.get(reservationId);
    const message = record?.warning ? confirmations[record.warning]
      : record?.receipt ? receiptMessage(record) + "你仍要加點嗎？" : "";
    const combined = [message, tabWarning].filter(Boolean).join("\n");
    // Consent covers this action only; it cannot resolve a previous request.
    return !combined || window.confirm(combined);
  }
  function refreshed(reservationId: string, key = visible?.key) {
    const record = records.current.get(reservationId);
    if (!record?.warning || record.warning === "unknown" || (record.receipt && key !== record.key)) return;
    if (record.operation) tab.acknowledgeRefreshed(record.operation);
    if (record.receipt) records.current.set(reservationId, { key: record.key, receipt: record.receipt });
    else records.current.delete(reservationId);
    render((n) => n + 1);
  }
  return { warning: visible?.warning, notice: receiptMessage(visible), mark, refreshReceipt, confirmBeforeAdd, refreshed };
}
