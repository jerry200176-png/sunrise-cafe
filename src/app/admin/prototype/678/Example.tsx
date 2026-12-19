"use client";

import Image from "next/image";
import { useState } from "react";
import { ClockPlus, Menu, Plus } from "lucide-react";
import type { ReservationStatus } from "@/types";
import { ActionBar } from "@/components/warm/ActionBar";
import { CategoryRail } from "@/components/warm/CategoryRail";
import { DetailDrawer, type DrawerValue } from "@/components/warm/DetailDrawer";
import { ItemCardGrid, type MenuCard } from "@/components/warm/ItemCardGrid";
import { SideNav } from "@/components/warm/SideNav";
import { StatusLegend } from "@/components/warm/StatusLegend";
import { TicketPanel } from "@/components/warm/TicketPanel";
import { clampQuantity, money, ticketTotals, type TicketLine } from "@/lib/warm-ui";
import { BOOKING, CATEGORIES, MENU, NAV, START_LINES } from "./sample-data";

const clock = (min: number) => `${Math.floor(min / 60)}:${String(min % 60).padStart(2, "0")}`;
type Drawer = { kind: "add"; menuId: string } | { kind: "edit"; lineId: string } | null;

/** 範例頁：七個元件接上假資料，全部可以操作（不會送出任何資料）。 */
export function Example({ initialDrawer = null, initialNav = false }: { initialDrawer?: Drawer; initialNav?: boolean }) {
  const [lines, setLines] = useState<TicketLine[]>(START_LINES);
  const [endMin, setEndMin] = useState(BOOKING.endMin);
  const [status, setStatus] = useState<ReservationStatus>("checked_in");
  const [category, setCategory] = useState("all");
  const [drawer, setDrawer] = useState<Drawer>(initialDrawer);
  const [navOpen, setNavOpen] = useState(initialNav);
  const [nextId, setNextId] = useState(START_LINES.length + 1);

  const done = status === "completed";
  const hours = (endMin - BOOKING.startMin) / 60;
  const roomFee = BOOKING.hourly * hours;
  const { due } = ticketTotals(lines, roomFee, BOOKING.deposit);
  const ordered = (menuId: string) => lines.filter((line) => line.menuId === menuId).reduce((sum, line) => sum + line.qty, 0);
  const cards: MenuCard[] = MENU.map((item) => ({ ...item, ordered: ordered(item.id) }));
  const shown = category === "all" ? cards : cards.filter((card) => card.categoryId === category);
  const rail = [{ id: "all", name: "全部", count: MENU.length }, ...CATEGORIES.map((c) => ({ ...c, count: MENU.filter((m) => m.categoryId === c.id).length }))];

  const editing = drawer?.kind === "edit" ? lines.find((line) => line.id === drawer.lineId) : undefined;
  const drawerItem = MENU.find((item) => item.id === (drawer?.kind === "add" ? drawer.menuId : editing?.menuId));

  function submit(value: DrawerValue) {
    if (!drawerItem) return;
    const options = drawerItem.options.filter((option) => value.optionIds.includes(option.id));
    const patch = { qty: clampQuantity(value.qty), options, note: value.note };
    if (editing) setLines((all) => all.map((line) => line.id === editing.id ? { ...line, ...patch } : line));
    else {
      setLines((all) => [...all, { id: `l${nextId}`, menuId: drawerItem.id, name: drawerItem.name, unitPrice: drawerItem.price, served: false, ...patch }]);
      setNextId((n) => n + 1);
    }
    setDrawer(null);
  }

  return (
    <div className="flex min-h-dvh flex-col bg-paper bg-[radial-gradient(ellipse_at_top_right,rgba(240,194,122,0.22),transparent_50%)] text-ink lg:h-dvh">
      <header className="flex h-14 shrink-0 items-center gap-2 border-b border-oak/50 bg-white/75 px-2 backdrop-blur lg:px-4">
        <button type="button" onClick={() => setNavOpen(true)} className="flex h-11 items-center gap-1.5 rounded-full px-3 text-[15px] text-ink-soft hover:bg-paper lg:hidden">
          <Menu aria-hidden className="h-5 w-5" strokeWidth={1.75} />選單
        </button>
        <Image src="/logo.webp" alt="昇咖啡" width={36} height={36} className="hidden h-9 w-9 rounded-lg lg:block" />
        <h1 className="font-serif text-lg font-medium">訂位詳情</h1>
        <span className="ml-1 hidden text-[13px] text-ink-soft sm:inline">範例・客人資料是假的</span>
        <StatusLegend className="ml-auto hidden lg:flex" />
      </header>

      <div className="flex flex-1 lg:min-h-0">
        <SideNav items={NAV} current="/admin/floor" mobileOpen={navOpen} onMobileClose={() => setNavOpen(false)} />
        <main className="grid flex-1 content-start gap-3 p-3 pb-28 lg:min-h-0 lg:grid-cols-[400px_1fr] lg:content-stretch lg:gap-4 lg:p-4">
          <div className="flex flex-col gap-3 lg:min-h-0">
            <div className="lg:-mx-2 lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:px-2 lg:pb-4">
              <TicketPanel locked={done} lines={lines} roomFee={roomFee} deposit={BOOKING.deposit}
                header={{
                  room: "包廂 A", guest: "王小姐", people: 4, code: "K7Q2", status,
                  time: `今天 ${clock(BOOKING.startMin)}–${clock(endMin)}`,
                  left: done ? "已結帳" : `還剩 ${endMin - BOOKING.nowMin} 分`,
                  next: `下一組 ${clock(BOOKING.nextMin)} 進場`,
                  roomFeeNote: `平日每小時 ${BOOKING.hourly}，用了 ${hours} 小時`,
                }}
                onServe={(id) => setLines((all) => all.map((line) => line.id === id ? { ...line, served: true } : line))}
                onOpenLine={(id) => setDrawer({ kind: "edit", lineId: id })} />
            </div>
            <StatusLegend className="px-1 lg:hidden" />
            <ActionBar actions={[
              { label: "延長 30 分", icon: ClockPlus, disabled: done || endMin + 30 > BOOKING.nextMin, onClick: () => setEndMin((m) => m + 30) },
              { label: "加點", icon: Plus, href: "#menu", phoneOnly: true },
              done
                ? { label: "已結帳", sub: `收了 ${money(due)}`, primary: true, disabled: true }
                : { label: "收好錢了，結帳", sub: `要收 ${money(due)}`, primary: true, onClick: () => setStatus("completed") },
            ]} />
          </div>

          <section id="menu" aria-labelledby="menu-heading" className="flex min-h-0 flex-col rounded-3xl bg-white/55 p-3 ring-1 ring-ink/[0.04] lg:p-4">
            <h2 id="menu-heading" className="mb-3 font-serif text-xl font-medium">加點</h2>
            <div className="grid min-h-0 flex-1 gap-3 lg:grid-cols-[7rem_1fr]">
              <CategoryRail categories={rail} value={category} onChange={setCategory} />
              <div className="min-h-0 overflow-y-auto">
                <ItemCardGrid items={shown} disabled={done} onPick={(item) => setDrawer({ kind: "add", menuId: item.id })} />
              </div>
            </div>
          </section>
        </main>
      </div>

      {drawerItem && (drawer?.kind === "add" || editing) && <DetailDrawer key={drawer?.kind === "add" ? drawer.menuId : editing?.id}
        mode={editing ? "edit" : "add"} item={drawerItem}
        initial={editing ? { qty: editing.qty, optionIds: editing.options.map((o) => o.id), note: editing.note } : undefined}
        onSubmit={submit} onClose={() => setDrawer(null)}
        onRemove={editing ? () => { setLines((all) => all.filter((line) => line.id !== editing.id)); setDrawer(null); } : undefined} />}
    </div>
  );
}
