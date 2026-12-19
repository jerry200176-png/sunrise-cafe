"use client";

import { Check } from "lucide-react";
import type { ReservationStatus } from "@/types";
import { amount, ticketTotals, type TicketLine } from "@/lib/warm-ui";
import { StatusMark } from "./StatusLegend";

export type TicketHeader = {
  room: string; guest: string; people: number; code: string; status: ReservationStatus;
  time: string; left: string; next?: string; roomFeeNote: string;
};

/**
 * 單據面板：一張白色客單卡。表頭 → 品項（出餐、品名、數量、金額）→ 合計 → 這組要收。
 * 點品名打開明細（改數量、備註、選項）；「送了」標記出餐。
 */
export function TicketPanel({ header, lines, roomFee, deposit, onServe, onOpenLine, locked = false }: {
  header: TicketHeader; lines: TicketLine[]; roomFee: number; deposit: number;
  onServe?: (id: string) => void; onOpenLine?: (id: string) => void; locked?: boolean;
}) {
  const totals = ticketTotals(lines, roomFee, deposit);
  return (
    <article aria-label={`${header.room} 客單`} className="relative rounded-3xl bg-white px-5 pb-5 pt-4 text-ink shadow-[0_1px_2px_rgba(43,32,24,0.05),0_16px_36px_-20px_rgba(43,32,24,0.28)] ring-1 ring-ink/[0.05] lg:px-6">
      <header className="relative">
        <p className="flex items-center gap-2 pr-28 text-sm text-ink-soft">{header.room}<StatusMark status={header.status} depositPaid={deposit > 0} /></p>
        <h2 className="mt-1 pr-28 font-serif text-[1.7rem] font-medium leading-tight">
          {header.guest}<span className="ml-2 font-sans text-base font-normal text-ink-soft">{header.people} 位</span>
        </h2>
        <p className="mt-1 text-[15px]">
          <span className="whitespace-nowrap">{header.time}</span>
          <span className="mx-1.5 text-ink-soft">·</span>
          <strong className="whitespace-nowrap font-medium">{header.left}</strong>
        </p>
        <p className="mt-0.5 text-[13px] text-ink-soft">
          訂位代號 {header.code}
          {header.next && <><span className="mx-1.5">·</span><span className="whitespace-nowrap">{header.next}</span></>}
        </p>
        {deposit > 0 && <p className="absolute right-0 top-0 flex items-center gap-1 rounded-full bg-paper-deep px-3 py-1.5 text-[13px] text-ink-soft">
          <Check aria-hidden className="h-3.5 w-3.5 text-leaf" strokeWidth={2.5} />訂金已收 {amount(deposit)}
        </p>}
      </header>

      <table className="mt-3 w-full border-collapse text-[15px]">
        <thead>
          <tr className="text-left text-xs text-ink-soft">
            <th scope="col" className="w-14 pb-1.5 font-medium">出餐</th>
            <th scope="col" className="pb-1.5 font-medium">品名</th>
            <th scope="col" className="w-12 pb-1.5 text-right font-medium">數量</th>
            <th scope="col" className="w-16 pb-1.5 text-right font-medium">金額</th>
          </tr>
        </thead>
        <tbody>
          {lines.length === 0 && <tr><td colSpan={4} className="border-t border-ink/[0.08] py-4 text-sm text-ink-soft">還沒點餐，點右邊的餐點就會加進來。</td></tr>}
          {lines.map((line, index) => (
            <tr key={line.id} className="border-t border-ink/[0.08]">
              <td className="py-1.5 pr-2">
                {line.served
                  ? <span aria-hidden className="ml-2 flex h-8 w-8 items-center justify-center rounded-full bg-leaf/10 text-leaf"><Check className="h-4 w-4" strokeWidth={2.5} /></span>
                  : <button type="button" disabled={locked} onClick={() => onServe?.(line.id)} aria-label={`${line.name} 送了`}
                    className="h-11 w-12 rounded-full bg-white text-sm font-medium ring-1 ring-ink/15 transition-colors duration-150 hover:text-leaf hover:ring-leaf/50 disabled:opacity-50">送了</button>}
              </td>
              <td className="py-1.5 pr-2">
                <button type="button" disabled={locked || !onOpenLine} onClick={() => onOpenLine?.(line.id)}
                  className="-mx-1 block min-h-11 w-full rounded-lg px-1 text-left hover:bg-paper disabled:hover:bg-transparent">
                  <span className="block font-medium leading-snug">{line.name}</span>
                  <span className="block text-[13px] text-ink-soft">
                    {[...line.options.map((option) => option.name), line.note].filter(Boolean).map((text) => `${text} · `).join("")}
                    {line.served ? <span className="text-leaf">已送</span> : "還沒送"}
                  </span>
                </button>
              </td>
              <td className="py-1.5 text-right tabular-nums text-ink-soft">×{line.qty}</td>
              <td className="py-1.5 text-right font-medium tabular-nums">{amount(totals.rows[index].amount)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <dl className="mt-2 space-y-1 border-t border-ink/[0.08] pt-3 text-[15px] tabular-nums text-ink-soft">
        <div className="flex items-baseline justify-between gap-3"><dt>包廂費 <span className="text-[13px] text-ink-soft">{header.roomFeeNote}</span></dt><dd>{amount(roomFee)}</dd></div>
        <div className="flex justify-between gap-3"><dt>餐費</dt><dd>{amount(totals.food)}</dd></div>
        {deposit > 0 && <div className="flex justify-between gap-3"><dt>已付訂金</dt><dd>−{amount(deposit)}</dd></div>}
      </dl>

      <div className="mt-4 flex items-end justify-between rounded-2xl bg-paper px-4 py-3.5">
        <span className="text-base text-ink">這組要收</span>
        <strong className="text-[2.4rem] font-medium leading-none tracking-tight text-caramel-deep tabular-nums" aria-live="polite">
          <span className="mr-1 text-lg font-normal">NT$</span>{amount(totals.due)}
        </strong>
      </div>
    </article>
  );
}
