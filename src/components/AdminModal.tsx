"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";

type AdminModalProps = {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  icon?: ReactNode;
  /** 儲存失敗的訊息，顯示在視窗內（不會被遮罩蓋住）。 */
  error?: string | null;
};

export function AdminModal({ open, title, onClose, children, icon, error }: AdminModalProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  // 呼叫端常傳入每次 render 都不同的 onClose；放進 ref，避免 effect 重跑把焦點從輸入框搶走。
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCloseRef.current();
    };
    document.addEventListener("keydown", onKey);
    const raf = requestAnimationFrame(() => panelRef.current?.focus());
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-ink/40 p-0 sm:p-4 backdrop-blur-sm overscroll-contain"
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-modal-title"
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        className="flex max-h-[90dvh] w-full max-w-md flex-col overflow-hidden rounded-t-3xl sm:rounded-3xl bg-white shadow-card outline-none"
      >
        <div className="flex shrink-0 items-center justify-between border-b border-ink/10 px-5 py-4">
          <div className="flex items-center gap-2">
            {icon}
            <h3 id="admin-modal-title" className="font-serif text-lg font-medium text-ink">
              {title}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="-mr-2 flex min-h-11 min-w-11 items-center justify-center rounded-full text-ink-soft hover:bg-paper-deep"
            aria-label="關閉"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        {error && (
          <p role="alert" className="mx-5 mt-4 rounded-xl border border-brick/30 bg-brick/10 px-3 py-2 text-sm text-brick">
            {error}
          </p>
        )}
        <div className="overflow-y-auto p-5">{children}</div>
      </div>
    </div>
  );
}
