import { Check, X } from "lucide-react";
import type { ReservationStatus } from "@/types";
import { RESERVATION_LEGEND, reservationStatusLook, type StatusLook } from "@/lib/warm-ui";

const TONE: Record<StatusLook["tone"], string> = {
  wait: "text-wood-600", go: "text-served", done: "text-ink-soft", off: "text-ink-soft",
};

function Shape({ shape }: { shape: StatusLook["shape"] }) {
  const base = "inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full";
  if (shape === "filled") return <span aria-hidden className={`${base} bg-current`} />;
  if (shape === "hollow") return <span aria-hidden className={`${base} border-2 border-current`} />;
  const Icon = shape === "check" ? Check : X;
  return <span aria-hidden className={base}><Icon className="h-3.5 w-3.5" strokeWidth={3} /></span>;
}

/** 單一狀態：形狀＋文字（不只靠顏色）。 */
export function StatusMark({ status, depositPaid, className = "" }: { status: ReservationStatus; depositPaid?: boolean; className?: string }) {
  const look = reservationStatusLook(status, depositPaid);
  return <span className={`inline-flex items-center gap-1.5 font-semibold ${TONE[look.tone]} ${className}`}><Shape shape={look.shape} />{look.label}</span>;
}

/** 訂位狀態圖例：一排小標記，順序＝客人從訂位到離開。 */
export function StatusLegend({ className = "" }: { className?: string }) {
  return (
    <ul aria-label="訂位狀態圖例" className={`flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] ${className}`}>
      {RESERVATION_LEGEND.map(({ status, depositPaid }) => (
        <li key={`${status}-${depositPaid ?? ""}`}><StatusMark status={status} depositPaid={depositPaid} /></li>
      ))}
    </ul>
  );
}
