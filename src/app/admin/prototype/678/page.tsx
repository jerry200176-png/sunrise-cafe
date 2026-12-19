import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { ActionBar } from "./ActionBar";
import { ItemCardGrid, type Category, type MenuCard } from "./ItemCardGrid";
import { TicketPanel, ticketTotals, type Ticket } from "./TicketPanel";
import s from "./proto.module.css";

// #678 Phase 0：靜態原型（溫暖現代）。不接 API、不讀資料庫、沒有任何導覽連到這裡。
export const metadata: Metadata = { title: "訂位詳情（示意）", robots: { index: false, follow: false } };

// 客人與訂位是假的；品項、價格、照片取自大安店公開菜單（/api/menu，照片在公開的 menu-photos 儲存桶）。
const PHOTO = "https://mzvsothlxamyltaswinj.supabase.co/storage/v1/object/public/menu-photos/309e2966-0a82-4032-9725-c54605ce2fbd/";

const TICKET: Ticket = {
  room: "包廂 A", guest: "王小姐", people: 4, code: "K7Q2", status: "已入座",
  time: "今天 14:00–16:00", left: "還剩 35 分", next: "下一組 17:00 進場",
  roomFeeNote: "平日每小時 300，用了 2 小時", roomFee: 600, deposit: 300,
  items: [
    { name: "拿鐵", note: "熱・少糖", qty: 2, unitPrice: 150, served: true },
    { name: "蜂蜜柚子茶", qty: 1, unitPrice: 160, served: true },
    { name: "提拉米蘇", qty: 2, unitPrice: 120, served: false },
    { name: "布朗尼", qty: 1, unitPrice: 120, served: false },
  ],
};

const CATEGORIES: Category[] = [
  { id: "pour", name: "手沖咖啡" }, { id: "espresso", name: "義式咖啡" }, { id: "tea", name: "茶類" },
  { id: "sweet", name: "甜點" }, { id: "light", name: "輕食" },
];

const MENU: MenuCard[] = [
  { name: "冰滴咖啡", price: 180, category: "pour", imageUrl: `${PHOTO}a71dd8e4-cdc3-44a5-8289-34c9fc4655c7.jpg` },
  { name: "美式咖啡", price: 110, category: "espresso", imageUrl: `${PHOTO}84e40d6e-f246-4907-8351-a65d6c27bb86.jpg` },
  { name: "拿鐵", price: 150, category: "espresso", ordered: 2, imageUrl: `${PHOTO}92aaa10f-0d82-4c25-9375-14501a367db9.jpg` },
  { name: "香草拿鐵", price: 160, category: "espresso", imageUrl: `${PHOTO}3bfccdbf-341f-4f64-9852-85da2730f13a.jpg` },
  { name: "蜂蜜柚子茶", price: 160, category: "tea", ordered: 1, imageUrl: `${PHOTO}098af14b-5f2d-4b42-b93f-e3044159a9dc.jpg` },
  { name: "法式經典伯爵茶", price: 220, category: "tea", imageUrl: `${PHOTO}66350a56-09b6-4c69-b06d-a7a3c734ecff.jpg` },
  { name: "阿里山烏龍", short: "烏龍", price: 220, category: "tea" },
  { name: "松柏嶺金萱", short: "金萱", price: 220, category: "tea" },
  { name: "提拉米蘇", price: 120, category: "sweet", ordered: 2, imageUrl: `${PHOTO}7f86aab7-8d9b-4592-bf94-8c445e74f98f.jpg` },
  { name: "布朗尼", price: 120, category: "sweet", ordered: 1, left: 2, imageUrl: `${PHOTO}207676aa-c037-48c2-bb32-0b6e47555815.jpg` },
  { name: "日本生吐司", price: 90, category: "light", soldOut: true, imageUrl: `${PHOTO}38695a83-be4f-4aa7-b671-3d93e7f032f3.jpg` },
  { name: "薯條", price: 120, category: "light", imageUrl: `${PHOTO}24c26986-adc1-4a0d-b9ff-1e37a1ca2f75.jpg` },
];

export default async function Prototype678({ searchParams }: { searchParams: Promise<{ cat?: string }> }) {
  const { cat: wanted } = await searchParams;
  const cat = CATEGORIES.some((c) => c.id === wanted) ? wanted! : "all";
  const { due } = ticketTotals(TICKET);

  return (
    <main className={`${s.root} flex min-h-dvh flex-col pb-28 lg:h-dvh lg:pb-0`}>
      <header className={`${s.topbar} flex h-14 shrink-0 items-center gap-2 px-2 lg:px-4`}>
        <Link href="/admin/floor" className="flex h-11 items-center gap-0.5 rounded-full pl-1 pr-3 text-[15px] font-medium">
          <ChevronLeft aria-hidden className="h-5 w-5" strokeWidth={2} />現場
        </Link>
        <h1 className={`${s.round} text-lg font-bold`}>訂位詳情</h1>
        <span className="ml-auto pr-2 text-[13px] opacity-80">示意畫面・客人資料是假的</span>
      </header>

      <div className="grid flex-1 gap-3 p-3 lg:min-h-0 lg:grid-cols-[420px_1fr] lg:gap-4 lg:p-4">
        <div className="flex flex-col gap-3 lg:min-h-0">
          <div className="lg:-mx-2 lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:px-2 lg:pb-4"><TicketPanel ticket={TICKET} /></div>
          <ActionBar due={`NT$ ${due.toLocaleString("zh-TW")}`} />
        </div>
        <ItemCardGrid items={MENU} categories={CATEGORIES} current={cat} hrefFor={(id) => `?cat=${id}`} />
      </div>
    </main>
  );
}
