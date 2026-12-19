"use client";

import type { LucideIcon } from "lucide-react";

export type BarAction = {
  label: string; sub?: string; icon?: LucideIcon; onClick?: () => void; href?: string;
  primary?: boolean; disabled?: boolean; phoneOnly?: boolean;
};

/**
 * 大按鈕動作列：手機固定在拇指搆得到的底部；平板放在單據正下方。
 * 只有一顆 primary（品牌焦糖，同官網「我要訂位」），通常是結帳；其他是白色按鈕。
 */
export function ActionBar({ actions }: { actions: BarAction[] }) {
  return (
    <div className="sticky-bottom-safe fixed inset-x-0 bottom-0 z-20 flex gap-2 border-t border-ink/[0.08] bg-paper/90 px-3 pt-3 backdrop-blur lg:static lg:z-auto lg:border-0 lg:bg-transparent lg:p-0 lg:backdrop-blur-none">
      {actions.map((action) => {
        const Icon = action.icon;
        const look = action.primary
          ? "flex-[1.6] flex-col bg-gradient-to-br from-caramel-deep to-[#8a5714] text-white shadow-[0_12px_24px_-14px_rgba(157,101,25,0.9)] hover:to-[#7a4c10]"
          : "flex-1 gap-1.5 bg-white text-ink ring-1 ring-ink/10 hover:ring-caramel/40";
        const body = <>
          {Icon && <Icon aria-hidden className="h-5 w-5 shrink-0" strokeWidth={1.75} />}
          <span className={action.primary ? "whitespace-nowrap text-base font-medium lg:text-lg" : "whitespace-nowrap text-[15px] font-medium"}>{action.label}</span>
          {action.sub && <span className="text-[13px] text-white/90">{action.sub}</span>}
        </>;
        const className = `${look} ${action.phoneOnly ? "lg:hidden" : ""} flex min-h-14 items-center justify-center rounded-[1.5rem] px-2 leading-tight transition-[transform,background-color] duration-150 active:scale-[0.97] disabled:opacity-50 disabled:active:scale-100 motion-reduce:transition-none lg:min-h-16`;
        return action.href
          ? <a key={action.label} href={action.href} className={className}>{body}</a>
          : <button key={action.label} type="button" disabled={action.disabled} onClick={action.onClick} className={className}>{body}</button>;
      })}
    </div>
  );
}
