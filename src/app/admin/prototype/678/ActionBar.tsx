import { ClockPlus, Plus } from "lucide-react";
import s from "./proto.module.css";

/** 大按鈕動作列：手機固定在拇指搆得到的底部；平板放在單據正下方。結帳是唯一的重色按鈕。 */
export function ActionBar({ due }: { due: string }) {
  return (
    <div className={`${s.actionBar} sticky-bottom-safe fixed inset-x-0 bottom-0 z-10 grid grid-cols-[1fr_0.8fr_1.45fr] gap-2 px-3 pt-3 lg:static lg:grid-cols-[1fr_1.5fr] lg:gap-3 lg:p-0`}>
      <button type="button" className={`${s.btn} flex min-h-14 items-center justify-center gap-1.5 px-2 lg:min-h-16`}>
        <ClockPlus aria-hidden className="h-5 w-5 shrink-0" strokeWidth={1.75} />
        <span className="whitespace-nowrap text-[15px] font-bold">延長 30 分</span>
      </button>
      <a href="#menu" className={`${s.btn} flex min-h-14 items-center justify-center gap-2 px-2 text-[15px] font-bold lg:hidden`}>
        <Plus aria-hidden className="h-5 w-5" strokeWidth={2} />加點
      </a>
      <button type="button" className={`${s.btnPrimary} flex min-h-14 flex-col items-center justify-center px-2 leading-tight lg:min-h-16`}>
        <span className="text-[17px] font-bold lg:text-lg">收好錢了，結帳</span>
        <span className="text-[13px] font-medium opacity-95">要收 {due}</span>
      </button>
    </div>
  );
}
