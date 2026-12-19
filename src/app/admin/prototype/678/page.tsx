import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { ActionBar } from "./ActionBar";
import { ItemCardGrid, type Category, type MenuCard } from "./ItemCardGrid";
import { TicketPanel, ticketTotals, type Ticket } from "./TicketPanel";
import s from "./proto.module.css";

// #678 Phase 0：靜態原型，給負責人選方向用。不接 API、不讀資料庫、沒有任何導覽連到這裡。
export const metadata: Metadata = { title: "訂位詳情（示意）", robots: { index: false, follow: false } };

const LOOKS = [{ id: "modern", name: "溫暖現代" }, { id: "real", name: "強擬真" }] as const;

const TICKET: Ticket = {
  room: "包廂 A", guest: "王小姐", people: 4, code: "K7Q2", status: "已入座",
  time: "今天 14:00–16:00", left: "還剩 35 分", next: "下一組 17:00 進場",
  roomFeeNote: "平日每小時 300，用了 2 小時", roomFee: 600, deposit: 300,
  items: [
    { name: "拿鐵", note: "熱・少糖", qty: 2, unitPrice: 150, served: true },
    { name: "檸檬氣泡飲", qty: 1, unitPrice: 130, served: true },
    { name: "原味司康", qty: 2, unitPrice: 90, served: false },
    { name: "巴斯克乳酪蛋糕", qty: 1, unitPrice: 140, served: false },
  ],
};

const CATEGORIES: Category[] = [
  { id: "coffee", name: "咖啡" }, { id: "tea", name: "茶飲" }, { id: "sweet", name: "甜點" }, { id: "light", name: "輕食" },
];

const MENU: MenuCard[] = [
  { name: "美式咖啡", short: "美式", price: 120, category: "coffee" },
  { name: "拿鐵", price: 150, category: "coffee", ordered: 2 },
  { name: "單品手沖", short: "手沖", price: 180, category: "coffee" },
  { name: "摩卡", price: 160, category: "coffee" },
  { name: "伯爵紅茶", short: "紅茶", price: 110, category: "tea" },
  { name: "抹茶拿鐵", short: "抹茶", price: 170, category: "tea" },
  { name: "檸檬氣泡飲", short: "氣泡", price: 130, category: "tea", ordered: 1 },
  { name: "原味司康", short: "司康", price: 90, category: "sweet", ordered: 2, left: 2 },
  { name: "巴斯克乳酪蛋糕", short: "巴斯克", price: 140, category: "sweet", ordered: 1 },
  { name: "焦糖鬆餅", short: "鬆餅", price: 180, category: "sweet", soldOut: true },
  { name: "奶油可頌", short: "可頌", price: 110, category: "light" },
  { name: "火腿起司帕尼尼", short: "帕尼尼", price: 200, category: "light" },
];

export default async function Prototype678({ searchParams }: { searchParams: Promise<{ look?: string; cat?: string }> }) {
  const params = await searchParams;
  const look = params.look === "real" ? "real" : "modern";
  const cat = CATEGORIES.some((c) => c.id === params.cat) ? params.cat! : "all";
  const href = (next: { look?: string; cat?: string }) => `?look=${next.look ?? look}&cat=${next.cat ?? cat}`;
  const { due } = ticketTotals(TICKET);

  return (
    <main data-look={look} className={`${s.root} flex min-h-dvh flex-col pb-28 lg:h-dvh lg:pb-0`}>
      <header className={`${s.topbar} flex h-14 shrink-0 items-center gap-2 px-2 lg:px-4`}>
        <Link href="/admin/floor" className="flex h-11 items-center gap-0.5 rounded-full pl-1 pr-3 text-[15px] font-medium">
          <ChevronLeft aria-hidden className="h-5 w-5" strokeWidth={2} />現場
        </Link>
        <h1 className={`${s.round} text-lg font-bold`}>訂位詳情</h1>
        <span className="ml-1 hidden text-[13px] opacity-80 sm:inline">示意畫面・資料是假的</span>
        <nav aria-label="樣式" className={`${s.toggle} ml-auto flex shrink-0`}>
          {LOOKS.map((option) => (
            <Link key={option.id} href={href({ look: option.id })} scroll={false} aria-current={look === option.id ? "page" : undefined}
              className="flex h-10 items-center px-3 text-sm">
              {option.name}
            </Link>
          ))}
        </nav>
      </header>

      <div className={`${s.bezel} flex-1 lg:m-3 lg:mt-0 lg:min-h-0`}>
        <div className="grid gap-3 p-3 lg:h-full lg:grid-cols-[420px_1fr] lg:gap-4 lg:p-4">
          <div className="flex flex-col gap-3 lg:min-h-0">
            <div className="lg:-mx-2 lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:px-2 lg:pb-4"><TicketPanel ticket={TICKET} /></div>
            <ActionBar due={`NT$ ${due.toLocaleString("zh-TW")}`} />
          </div>
          <ItemCardGrid items={MENU} categories={CATEGORIES} current={cat} hrefFor={(id) => href({ cat: id })} />
        </div>
      </div>
    </main>
  );
}
