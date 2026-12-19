"use client";

import Link from "next/link";
import { useState } from "react";
import { PanelLeftClose, PanelLeftOpen, type LucideIcon } from "lucide-react";
import { AdminModal } from "@/components/AdminModal";

export type NavItem = { href: string; label: string; icon: LucideIcon };

/**
 * 直向功能列：木紋底、圖示＋小字。平板常駐左側，可收合（只剩圖示＋小字）或展開（圖示＋整行字）；
 * 手機不佔版面，由頂列的「選單」按鈕打開（沿用 AdminModal 底部彈出）。目前頁面用 aria-current 標示。
 */
export function SideNav({ items, current, mobileOpen = false, onMobileClose }: {
  items: NavItem[]; current: string; mobileOpen?: boolean; onMobileClose?: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const Toggle = expanded ? PanelLeftClose : PanelLeftOpen;
  return (
    <>
      <nav aria-label="後台功能" className={`wood-grain hidden shrink-0 flex-col gap-1 p-2 text-ticket lg:flex ${expanded ? "w-48" : "w-[4.75rem]"}`}>
        {items.map((item) => {
          const on = item.href === current;
          return (
            <Link key={item.href} href={item.href} aria-current={on ? "page" : undefined}
              className={`flex min-h-14 items-center rounded-xl transition-colors duration-150 ${expanded ? "gap-3 px-3" : "flex-col justify-center gap-0.5"} ${on ? "bg-ticket font-bold text-wood-900" : "hover:bg-white/10"}`}>
              <item.icon aria-hidden className="h-5 w-5 shrink-0" strokeWidth={1.75} />
              <span className={expanded ? "text-[15px]" : "text-xs"}>{item.label}</span>
            </Link>
          );
        })}
        <button type="button" onClick={() => setExpanded((v) => !v)} aria-expanded={expanded} aria-label={expanded ? "收合功能列" : "展開功能列"}
          className="mt-auto flex min-h-11 items-center justify-center rounded-xl hover:bg-white/10">
          <Toggle aria-hidden className="h-5 w-5" strokeWidth={1.75} />
        </button>
      </nav>

      <AdminModal open={mobileOpen} title="後台功能" onClose={() => onMobileClose?.()}>
        <nav aria-label="後台功能" className="grid grid-cols-3 gap-2">
          {items.map((item) => {
            const on = item.href === current;
            return (
              <Link key={item.href} href={item.href} aria-current={on ? "page" : undefined}
                className={`flex min-h-20 flex-col items-center justify-center gap-1 rounded-2xl border-[1.5px] text-sm ${on ? "border-wood-900 bg-wood-900 font-bold text-ticket" : "border-ink/15 bg-ticket text-ink"}`}>
                <item.icon aria-hidden className="h-6 w-6" strokeWidth={1.75} />{item.label}
              </Link>
            );
          })}
        </nav>
      </AdminModal>
    </>
  );
}
