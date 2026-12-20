"use client";

import { X } from "lucide-react";

type ConfirmDialogProps = {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: "danger" | "default";
  onConfirm: () => void;
  onCancel: () => void;
};

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = "確認",
  cancelLabel = "取消",
  variant = "danger",
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  if (!open) return null;

  const confirmClass =
    variant === "danger"
      ? "bg-brick text-white hover:bg-brick/90"
      : "bg-caramel-deep text-white hover:bg-caramel-deeper";

  return (
    <div
      className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-ink/40 p-0 sm:p-4 overscroll-contain"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
      onClick={onCancel}
    >
      <div
        className="flex w-full max-w-sm flex-col overflow-hidden rounded-t-3xl sm:rounded-3xl bg-white shadow-card"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-center justify-between border-b border-ink/10 px-4 py-3">
          <h2 id="confirm-dialog-title" className="font-serif text-lg font-medium text-ink">
            {title}
          </h2>
          <button
            type="button"
            onClick={onCancel}
            className="-mr-2 min-h-11 min-w-11 flex items-center justify-center rounded-full text-ink-soft hover:bg-paper-deep"
            aria-label="關閉"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <p className="px-4 py-4 text-sm text-ink">{message}</p>
        <div className="flex gap-2 border-t border-ink/10 px-4 py-3">
          <button
            type="button"
            onClick={onCancel}
            className="flex-1 rounded-full border border-ink/15 px-4 py-2.5 text-sm font-medium text-ink hover:bg-paper min-h-11"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className={`flex-1 rounded-full px-4 py-2.5 min-h-11 text-sm font-medium ${confirmClass}`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
