import { Check } from "lucide-react";
import s from "./proto.module.css";

export type TicketItem = { name: string; note?: string; qty: number; unitPrice: number; served: boolean };
export type Ticket = {
  room: string; guest: string; people: number; code: string; time: string; left: string; next: string; status: string;
  items: TicketItem[]; roomFeeNote: string; roomFee: number; deposit: number;
};

const num = (n: number) => n.toLocaleString("zh-TW");

// 示意用：真畫面的金額由 room-checkout 計算，這裡只把假資料加起來。
export function ticketTotals(ticket: Ticket) {
  const food = ticket.items.reduce((sum, item) => sum + item.qty * item.unitPrice, 0);
  return { food, due: ticket.roomFee + food - ticket.deposit };
}

/** 單據面板：一張紙本客單。表頭 → 品項 → 撕線 → 這組要收。 */
export function TicketPanel({ ticket }: { ticket: Ticket }) {
  const { food, due } = ticketTotals(ticket);
  return (
    <div className={s.clipboard}>
      <article className={`${s.ticket} px-5 pb-4 pt-3.5`} aria-label={`${ticket.room} 客單`}>
        <header className="relative">
          <p className="flex items-center gap-2 pr-28 text-sm font-semibold text-[var(--ink-soft)]">
            {ticket.room}
            <span className={`${s.statusOk} inline-flex items-center gap-1.5`}>
              <span aria-hidden className="h-2.5 w-2.5 rounded-full bg-current" />
              {ticket.status}
            </span>
          </p>
          <h2 className={`${s.round} mt-1 pr-28 text-[1.75rem] font-bold leading-tight`}>
            {ticket.guest}
            <span className="ml-2 text-base font-medium text-[var(--ink-soft)]">{ticket.people} 位</span>
          </h2>
          <p className="mt-1 text-[15px]">
            <span className="whitespace-nowrap">{ticket.time}</span>
            <span className="mx-1.5 text-[var(--ink-soft)]">·</span>
            <strong className="whitespace-nowrap font-semibold">{ticket.left}</strong>
          </p>
          <p className="mt-0.5 text-[13px] text-[var(--ink-soft)]">訂位代號 {ticket.code}<span className="mx-1.5">·</span><span className="whitespace-nowrap">{ticket.next}</span></p>
          <p className={`${s.stamp} ${s.round} absolute right-0 top-1 flex flex-col items-center px-2.5 py-1.5 leading-tight`}>
            <span className="flex items-center gap-1 text-[13px] font-bold"><Check aria-hidden className="h-3.5 w-3.5" strokeWidth={3} />訂金已收</span>
            <span className="text-[15px] font-bold">NT$ {num(ticket.deposit)}</span>
          </p>
        </header>

        <table className="mt-3 w-full border-collapse text-[15px]">
          <thead>
            <tr className="text-left text-[13px] text-[var(--ink-soft)]">
              <th scope="col" className="w-14 pb-1.5 font-medium">出餐</th>
              <th scope="col" className="pb-1.5 font-medium">品名</th>
              <th scope="col" className="w-12 pb-1.5 text-right font-medium">數量</th>
              <th scope="col" className="w-16 pb-1.5 text-right font-medium">金額</th>
            </tr>
          </thead>
          <tbody>
            {ticket.items.map((item) => (
              <tr key={item.name} className="border-t border-dashed border-[var(--line)]">
                <td className="py-1.5 pr-2">
                  {item.served
                    ? <span aria-hidden className={`${s.servedMark} ml-2 flex h-8 w-8 items-center justify-center rounded-full`}><Check className="h-4 w-4" strokeWidth={3} /></span>
                    : <button type="button" aria-label={`${item.name} 送了`} className={`${s.servedBtn} h-11 w-12 text-sm font-semibold`}>送了</button>}
                </td>
                <td className="py-1.5 pr-2">
                  <p className="font-semibold leading-snug">{item.name}</p>
                  <p className="text-[13px] text-[var(--ink-soft)]">
                    {item.note && <>{item.note} · </>}
                    {item.served ? <span className={`${s.statusOk} font-semibold`}>已送</span> : "還沒送"}
                  </p>
                </td>
                <td className="py-1.5 text-right">×{item.qty}</td>
                <td className="py-1.5 text-right font-semibold">{num(item.qty * item.unitPrice)}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <dl className="mt-2 space-y-1 border-t border-dashed border-[var(--line)] pt-2.5 text-[15px]">
          <div className="flex items-baseline justify-between gap-3">
            <dt>包廂費 <span className="text-[13px] text-[var(--ink-soft)]">{ticket.roomFeeNote}</span></dt>
            <dd>{num(ticket.roomFee)}</dd>
          </div>
          <div className="flex justify-between gap-3"><dt>餐費</dt><dd>{num(food)}</dd></div>
          <div className="flex justify-between gap-3"><dt>已付訂金</dt><dd>−{num(ticket.deposit)}</dd></div>
        </dl>

        <div className={`${s.perforation} mt-3 flex items-end justify-between pt-3.5`}>
          <span className={`${s.round} text-lg font-bold`}>這組要收</span>
          <strong className={`${s.due} ${s.round} text-[2.5rem] font-bold leading-none`}>
            <span className="mr-1 text-xl">NT$</span>{num(due)}
          </strong>
        </div>
      </article>
    </div>
  );
}
