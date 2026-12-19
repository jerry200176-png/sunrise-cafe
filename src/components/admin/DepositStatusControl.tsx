"use client";

import { useState } from "react";
import { Check, Edit2, RotateCcw, AlertCircle, MessageSquare, Loader2, Landmark, StickyNote } from "lucide-react";
import { format } from "date-fns";
import { zhTW } from "date-fns/locale";
import { toTaipei } from "@/lib/datetime";
import type { Reservation } from "@/types";
import { paymentNoteLabel } from "@/lib/payment-event-payload";
import { DepositPaidDialog, transferInfoLabel, type DepositInfo } from "@/components/admin/DepositPaidDialog";

interface DepositStatusControlProps {
  reservation: Reservation;
  isDepositRequired: boolean;
  onUpdateDepositStatus: (id: string, isPaid: boolean, info?: DepositInfo) => Promise<void>;
  onUpdateDepositInfo: (id: string, info: DepositInfo) => Promise<void>;
  onOpenConfirm?: (title: string, message: string) => Promise<boolean>;
  onOpenDepositDialog?: (reservation: Reservation) => void;
  disabled?: boolean;
  variant?: "desktop" | "mobile";
}

export function DepositStatusControl({
  reservation: r,
  isDepositRequired: required,
  onUpdateDepositStatus,
  onUpdateDepositInfo,
  onOpenConfirm,
  onOpenDepositDialog,
  disabled = false,
  variant = "desktop",
}: DepositStatusControlProps) {
  const [loading, setLoading] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);

  const isPaid = Boolean(r.is_deposit_paid);
  const note = paymentNoteLabel(r.deposit_payment_note);
  const transferInfo = transferInfoLabel(r);
  const notifiedAt = r.deposit_approved_notified_at ? toTaipei(r.deposit_approved_notified_at) : null;
  const hasPendingReviews = (r.pending_payment_reviews ?? 0) > 0;

  // 核准（未付）或修改付款資料（已付）都走同一個表單，讓店員留下對帳資訊
  const openDialog = async () => {
    if (loading || disabled) return;
    if (!isPaid && hasPendingReviews && onOpenConfirm) {
      const ok = await onOpenConfirm(
        "付款待審核提醒",
        `此訂位有 ${r.pending_payment_reviews} 筆截圖/事件待審核。\n\n建議至「付款審核」頁面核准，避免與 LINE 審核記錄脫鉤。\n\n仍要直接核准訂金？`
      );
      if (!ok) return;
    }
    if (onOpenDepositDialog) onOpenDepositDialog(r);
    else setDialogOpen(true);
  };

  const handleDialogConfirm = async (info: DepositInfo) => {
    setDialogOpen(false);
    setLoading(true);
    try {
      if (isPaid) await onUpdateDepositInfo(r.id, info);
      else await onUpdateDepositStatus(r.id, true, info);
    } finally {
      setLoading(false);
    }
  };

  // 4. Reset back to unpaid
  const handleMarkUnpaid = async () => {
    if (loading || disabled) return;
    if (onOpenConfirm) {
      const ok = await onOpenConfirm(
        "改回未付訂金",
        "確定要將此訂位的訂金狀態改為「未付訂金」嗎？"
      );
      if (!ok) return;
    }

    setLoading(true);
    try {
      await onUpdateDepositStatus(r.id, false, {
        deposit_paid_on: null,
        deposit_last_five: null,
        deposit_payment_note: null,
      });
    } finally {
      setLoading(false);
    }
  };

  if (!required && !isPaid) {
    return null;
  }

  return (
    <div
      className={`flex flex-wrap items-center gap-x-1.5 gap-y-0.5 rounded-2xl bg-paper px-2.5 py-1.5 text-xs ring-1 transition-colors ${
        isPaid ? "ring-leaf/30" : "ring-caramel/40"
      } ${variant === "mobile" ? "w-full" : ""}`}
    >
      {/* 狀態、付款資料、動作排同一列；副作用說明靠右（手機放不下就換到下一行） */}
      {isPaid ? (
        <span className="inline-flex items-center gap-1 rounded-full bg-leaf/10 px-2.5 py-0.5 text-xs font-medium text-leaf ring-1 ring-leaf/30">
          <Check className="h-3.5 w-3.5" strokeWidth={2.5} />
          已付訂金
        </span>
      ) : (
        <span className="inline-flex items-center gap-1 rounded-full bg-paper-deep px-2.5 py-0.5 text-xs font-medium text-caramel-deeper ring-1 ring-caramel/50">
          需收訂金
        </span>
      )}

      {transferInfo && (
        <span
          className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-0.5 font-medium text-ink ring-1 ring-ink/10"
          title="匯款資料"
        >
          <Landmark className="h-3 w-3 text-ink-soft" aria-hidden />{transferInfo}
        </span>
      )}

      {note && (
        <span
          className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-0.5 font-medium text-ink ring-1 ring-ink/10"
          title="付款備註"
        >
          <StickyNote className="h-3 w-3 text-ink-soft" aria-hidden />{note}
        </span>
      )}

      {hasPendingReviews && (
        <a
          href="/admin/payments"
          className="inline-flex items-center gap-1 rounded-full bg-paper-deep px-2.5 py-0.5 text-xs font-medium text-caramel-deeper ring-1 ring-caramel/50 hover:bg-white"
        >
          <AlertCircle className="h-3 w-3" />
          付款待審核 ×{r.pending_payment_reviews}
        </a>
      )}

      {/* 手機：動作換到第二行，第一行放狀態和說明；平板：同一行 */}
      <span className="order-last flex basis-full items-center gap-1 sm:order-none sm:basis-auto">
      {!isPaid ? (
        <button
          type="button"
          disabled={loading || disabled}
          onClick={openDialog}
          className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-full px-3 text-sm font-medium text-caramel-deeper ring-1 ring-caramel/50 hover:bg-white disabled:opacity-50"
        >
          {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
          核准訂金
        </button>
      ) : (
        <>
          <button
            type="button"
            disabled={loading || disabled}
            onClick={openDialog}
            className="inline-flex min-h-11 items-center justify-center gap-1 rounded-full px-2 text-sm font-medium hover:bg-paper-deep disabled:opacity-50 text-ink"
          >
            <Edit2 className="h-3.5 w-3.5 text-ink-soft" />
            {transferInfo || note ? "修改付款資料" : "補填付款資料"}
          </button>

          {/* Reset to Unpaid */}
          <button
            type="button"
            disabled={loading || disabled}
            onClick={handleMarkUnpaid}
            className="inline-flex min-h-11 items-center justify-center gap-1 rounded-full px-2 text-sm font-medium hover:bg-paper-deep disabled:opacity-50 text-brick"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            改為未付
          </button>
        </>
      )}
      </span>

      {/* Side Effect Disclosure Badge */}
      <span className="ml-auto text-xs text-ink-soft">
        {isPaid ? (
          notifiedAt ? (
            <span
              className="inline-flex items-center gap-1 text-leaf"
              title={`LINE 平台已於 ${format(notifiedAt, "yyyy/MM/dd HH:mm", { locale: zhTW })} 接受通知`}
            >
              <MessageSquare className="h-3 w-3" />
              LINE 平台已接受（不重複）
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 text-ink-soft">
              <MessageSquare className="h-3 w-3" />
              未推播通知
            </span>
          )
        ) : (
          <span className="inline-flex items-center gap-1 text-caramel-deeper" title="核准後將自動觸發 LINE 群組與客人通知">
            <MessageSquare className="h-3 w-3" />
            核准自動發 LINE 通知
          </span>
        )}
      </span>

      {dialogOpen && (
        <DepositPaidDialog
          title={isPaid ? "修改付款資料" : "核准訂金"}
          initial={{
            deposit_paid_on: r.deposit_paid_on,
            deposit_last_five: r.deposit_last_five,
            deposit_payment_note: note,
          }}
          onConfirm={handleDialogConfirm}
          onCancel={() => setDialogOpen(false)}
        />
      )}
    </div>
  );
}
