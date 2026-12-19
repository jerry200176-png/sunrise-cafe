"use client";

import { useState } from "react";
import { Minus, Plus } from "lucide-react";
import { AdminModal } from "@/components/AdminModal";
import { ZoomableImage } from "@/components/ZoomableImage";
import { MAX_QTY, MIN_QTY, clampQuantity, lineAmount, money, type TicketOption } from "@/lib/warm-ui";

export type DrawerItem = { name: string; price: number; imageUrl?: string | null; options: TicketOption[] };
export type DrawerValue = { qty: number; optionIds: string[]; note: string };

/**
 * 明細抽屜：點餐點或客單上的一列後打開。單價、± 數量、選項開關、備註、小計。
 * 外框沿用後台共用的 AdminModal（手機從底部滑出、平板置中、Esc 關閉）。
 */
export function DetailDrawer({ item, initial, mode, onSubmit, onRemove, onClose }: {
  item: DrawerItem; initial?: DrawerValue; mode: "add" | "edit";
  onSubmit: (value: DrawerValue) => void; onRemove?: () => void; onClose: () => void;
}) {
  const [qty, setQty] = useState(initial?.qty ?? 1);
  const [optionIds, setOptionIds] = useState<string[]>(initial?.optionIds ?? []);
  const [note, setNote] = useState(initial?.note ?? "");
  const chosen = item.options.filter((option) => optionIds.includes(option.id));
  const toggle = (id: string) => setOptionIds((ids) => ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]);
  const step = "flex h-12 w-12 items-center justify-center rounded-full bg-white text-ink ring-1 ring-ink/15 disabled:opacity-35";

  return (
    <AdminModal open title={item.name} onClose={onClose}>
      <div className="space-y-4 text-ink">
        <div className="flex items-center gap-3">
          {item.imageUrl && <ZoomableImage src={item.imageUrl} alt={item.name} sizes="80px" className="h-20 w-20 shrink-0 overflow-hidden rounded-xl bg-paper-deep" />}
          <p className="text-[15px]">單價 <strong className="tabular-nums">{money(item.price)}</strong></p>
        </div>

        <div className="flex items-center justify-between">
          <span id="qty-label" className="font-semibold">數量</span>
          <div role="group" aria-labelledby="qty-label" className="flex items-center gap-3">
            <button type="button" aria-label="少一份" disabled={qty <= MIN_QTY} onClick={() => setQty((n) => clampQuantity(n - 1))} className={step}><Minus className="h-5 w-5" /></button>
            <output aria-live="polite" className="w-8 text-center text-2xl font-medium tabular-nums">{qty}</output>
            <button type="button" aria-label="多一份" disabled={qty >= MAX_QTY} onClick={() => setQty((n) => clampQuantity(n + 1))} className={step}><Plus className="h-5 w-5" /></button>
          </div>
        </div>

        {item.options.length > 0 && <fieldset>
          <legend className="mb-2 font-semibold">選項</legend>
          <div className="space-y-2">
            {item.options.map((option) => {
              const on = optionIds.includes(option.id);
              return (
                <button key={option.id} type="button" role="switch" aria-checked={on} onClick={() => toggle(option.id)}
                  className="flex min-h-12 w-full items-center justify-between rounded-xl border-[1.5px] border-ink/15 bg-white px-3 text-left">
                  <span>{option.name}{option.price ? <span className="ml-1 text-sm text-ink-soft">+{option.price}</span> : null}</span>
                  <span className="flex items-center gap-2 text-sm font-semibold">
                    <span className={on ? "text-caramel-deep" : "text-ink-soft"}>{on ? "要" : "不要"}</span>
                    <span aria-hidden className={`relative h-7 w-12 rounded-full transition-colors duration-150 ${on ? "bg-caramel-deep" : "bg-ink/20"}`}>
                      <span className={`absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-[left] duration-150 ${on ? "left-6" : "left-1"}`} />
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </fieldset>}

        <label className="block">
          <span className="mb-1 block font-semibold">備註</span>
          <textarea value={note} onChange={(event) => setNote(event.target.value)} maxLength={200} rows={2} placeholder="例如：少冰、晚點上"
            className="w-full rounded-xl border-[1.5px] border-ink/15 bg-white p-3 text-[15px] placeholder:text-ink-soft" />
        </label>

        <div className="flex items-center justify-between border-t border-ink/[0.08] pt-3">
          <span className="font-semibold">小計</span>
          <strong className="text-2xl font-medium tabular-nums text-caramel-deep">{money(lineAmount({ qty, unitPrice: item.price, options: chosen }))}</strong>
        </div>

        <div className={`grid gap-2 ${mode === "edit" && onRemove ? "grid-cols-[auto_1fr_1.4fr]" : "grid-cols-[1fr_1.4fr]"}`}>
          {mode === "edit" && onRemove && <button type="button" onClick={onRemove} className="h-12 rounded-2xl border-[1.5px] border-ink/20 px-3 font-medium">刪掉這項</button>}
          <button type="button" onClick={onClose} className="h-12 rounded-2xl border-[1.5px] border-ink/20 font-medium">取消</button>
          <button type="button" onClick={() => onSubmit({ qty, optionIds, note: note.trim() })} className="h-12 rounded-2xl bg-caramel-deep font-medium text-white hover:bg-[#8a5714]">
            {mode === "add" ? `加入 ${qty} 份` : "改好了"}
          </button>
        </div>
      </div>
    </AdminModal>
  );
}
