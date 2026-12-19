// #678 木質紙感元件的純邏輯：客單金額、數量範圍、訂位狀態對照。元件與測試共用。
import type { ReservationStatus } from "@/types";

export type TicketOption = { id: string; name: string; price: number };
export type TicketLine = {
  id: string; menuId?: string; name: string; qty: number; unitPrice: number;
  options: TicketOption[]; note: string; served: boolean;
};

export const MIN_QTY = 1;
export const MAX_QTY = 99;

/** 數量只能是 1–99 的整數；亂打的值退回 1。 */
export function clampQuantity(value: number): number {
  if (!Number.isFinite(value)) return MIN_QTY;
  return Math.min(MAX_QTY, Math.max(MIN_QTY, Math.round(value)));
}

/** 一列的金額＝數量 ×（單價＋選項加價）。 */
export function lineAmount(line: Pick<TicketLine, "qty" | "unitPrice" | "options">): number {
  return line.qty * (line.unitPrice + line.options.reduce((sum, option) => sum + option.price, 0));
}

/**
 * 客單合計。每一列金額和合計放在同一份資料裡，畫面右側那一欄才會上下對齊、加起來一定等於餐費。
 * 示意用：正式畫面的金額仍以 room-checkout 計算為準（Phase 2 接上時改成吃它的結果）。
 */
export function ticketTotals(lines: TicketLine[], roomFee: number, deposit: number) {
  const rows = lines.map((line) => ({ id: line.id, amount: lineAmount(line) }));
  const food = rows.reduce((sum, row) => sum + row.amount, 0);
  return { rows, food, roomFee, deposit, due: roomFee + food - deposit };
}

export const money = (n: number) => `NT$ ${Math.round(n).toLocaleString("zh-TW")}`;
export const amount = (n: number) => Math.round(n).toLocaleString("zh-TW");

/** 狀態一律「形狀＋文字」，顏色只是第三層提示。用字沿用訂位列表既有說法。 */
export type StatusShape = "hollow" | "filled" | "check" | "cross";
export type StatusTone = "wait" | "go" | "done" | "off";
export type StatusLook = { label: string; shape: StatusShape; tone: StatusTone };

export function reservationStatusLook(status: ReservationStatus, depositPaid = false): StatusLook {
  switch (status) {
    case "pending": return { label: "待確認", shape: "hollow", tone: "wait" };
    case "confirmed": return depositPaid
      ? { label: "已付訂金", shape: "filled", tone: "wait" }
      : { label: "已確認", shape: "hollow", tone: "go" };
    case "checked_in": return { label: "已到店", shape: "filled", tone: "go" };
    case "completed": return { label: "已完成", shape: "check", tone: "done" };
    case "cancelled": return { label: "已取消", shape: "cross", tone: "off" };
    case "no_show": return { label: "沒來", shape: "cross", tone: "off" };
    // 舊資料的 paid 等：當成已結束，字由呼叫端給（StatusMark 的 label）
    default: return { label: "已完成", shape: "check", tone: "done" };
  }
}

/** 圖例順序＝一組客人從訂位到離開的順序。 */
export const RESERVATION_LEGEND: Array<{ status: ReservationStatus; depositPaid?: boolean }> = [
  { status: "pending" }, { status: "confirmed", depositPaid: true }, { status: "checked_in" },
  { status: "completed" }, { status: "cancelled" },
];
