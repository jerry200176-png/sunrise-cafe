import { Check, X } from "lucide-react";
import type { ReservationStatus } from "@/types";
import { RESERVATION_LEGEND, reservationStatusLook, type StatusLook } from "@/lib/warm-ui";

const TONE: Record<StatusLook["tone"], string> = {
  wait: "text-caramel-deeper" /* 焦糖再深一階：晨光底上仍 ≥ 5:1 */, go: "text-leaf", done: "text-ink-soft", off: "text-ink-soft",
};

function Shape({ shape }: { shape: StatusLook["shape"] }) {
  const base = "inline-flex h-3 w-3 shrink-0 items-center justify-center rounded-full";
  if (shape === "filled") return <span aria-hidden className={`${base} bg-current`} />;
  if (shape === "hollow") return <span aria-hidden className={`${base} border border-current`} />;
  const Icon = shape === "check" ? Check : X;
  return <span aria-hidden className={base}><Icon className="h-3.5 w-3.5" strokeWidth={2.5} /></span>;
}

/** 單一狀態：形狀＋文字（不只靠顏色）。label：沿用畫面原本的字（例如訂位列表的「未到店」）。 */
export function StatusMark({ status, depositPaid, label, className = "" }: { status: ReservationStatus; depositPaid?: boolean; label?: string; className?: string }) {
  const look = reservationStatusLook(status, depositPaid);
  return <span className={`inline-flex items-center gap-1.5 font-medium ${TONE[look.tone]} ${className}`}><Shape shape={look.shape} />{label ?? look.label}</span>;
}

/** 訂位狀態圖例：一排小標記，順序＝客人從訂位到離開。 */
export function StatusLegend({ className = "" }: { className?: string }) {
  return (
    <ul aria-label="訂位狀態圖例" className={`flex flex-wrap items-center gap-x-3.5 gap-y-1 text-caption ${className}`}>
      {RESERVATION_LEGEND.map(({ status, depositPaid }) => (
        <li key={`${status}-${depositPaid ?? ""}`}><StatusMark status={status} depositPaid={depositPaid} /></li>
      ))}
    </ul>
  );
}
