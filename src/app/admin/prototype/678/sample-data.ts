// #678 範例頁的資料。客人與訂位是假的；品項、價格、照片取自大安店公開菜單
//（/api/menu，照片在公開的 menu-photos 儲存桶，客人點餐頁也顯示同一批）。
import { Box, CalendarCheck, CalendarDays, ClipboardList, DollarSign, LayoutDashboard } from "lucide-react";
import type { NavItem } from "@/components/warm/SideNav";
import type { TicketOption, TicketLine } from "@/lib/warm-ui";

const PHOTO = "https://mzvsothlxamyltaswinj.supabase.co/storage/v1/object/public/menu-photos/309e2966-0a82-4032-9725-c54605ce2fbd/";

export type SampleItem = {
  id: string; name: string; price: number; categoryId: string; imageUrl?: string; short?: string;
  left?: number; soldOut?: boolean; options: TicketOption[];
};

const COFFEE: TicketOption[] = [{ id: "less-sugar", name: "少糖", price: 0 }, { id: "iced", name: "冰的", price: 0 }, { id: "oat", name: "燕麥奶", price: 20 }];
const TEA: TicketOption[] = [{ id: "less-ice", name: "少冰", price: 0 }, { id: "no-sugar", name: "無糖", price: 0 }];
const FOOD: TicketOption[] = [{ id: "warm", name: "加熱", price: 0 }];

export const CATEGORIES = [
  { id: "pour", name: "手沖咖啡" }, { id: "espresso", name: "義式咖啡" }, { id: "tea", name: "茶類" },
  { id: "sweet", name: "甜點" }, { id: "light", name: "輕食" },
];

export const MENU: SampleItem[] = [
  { id: "cold-brew", name: "冰滴咖啡", price: 180, categoryId: "pour", imageUrl: `${PHOTO}a71dd8e4-cdc3-44a5-8289-34c9fc4655c7.jpg`, options: COFFEE },
  { id: "americano", name: "美式咖啡", price: 110, categoryId: "espresso", imageUrl: `${PHOTO}84e40d6e-f246-4907-8351-a65d6c27bb86.jpg`, options: COFFEE },
  { id: "latte", name: "拿鐵", price: 150, categoryId: "espresso", imageUrl: `${PHOTO}92aaa10f-0d82-4c25-9375-14501a367db9.jpg`, options: COFFEE },
  { id: "vanilla-latte", name: "香草拿鐵", price: 160, categoryId: "espresso", imageUrl: `${PHOTO}3bfccdbf-341f-4f64-9852-85da2730f13a.jpg`, options: COFFEE },
  { id: "pomelo-tea", name: "蜂蜜柚子茶", price: 160, categoryId: "tea", imageUrl: `${PHOTO}098af14b-5f2d-4b42-b93f-e3044159a9dc.jpg`, options: TEA },
  { id: "earl-grey", name: "法式經典伯爵茶", price: 220, categoryId: "tea", imageUrl: `${PHOTO}66350a56-09b6-4c69-b06d-a7a3c734ecff.jpg`, options: TEA },
  { id: "oolong", name: "阿里山烏龍", short: "烏龍", price: 220, categoryId: "tea", options: TEA },
  { id: "jinxuan", name: "松柏嶺金萱", short: "金萱", price: 220, categoryId: "tea", options: TEA },
  { id: "tiramisu", name: "提拉米蘇", price: 120, categoryId: "sweet", imageUrl: `${PHOTO}7f86aab7-8d9b-4592-bf94-8c445e74f98f.jpg`, options: [] },
  { id: "brownie", name: "布朗尼", price: 120, categoryId: "sweet", left: 2, imageUrl: `${PHOTO}207676aa-c037-48c2-bb32-0b6e47555815.jpg`, options: FOOD },
  { id: "toast", name: "日本生吐司", price: 90, categoryId: "light", soldOut: true, imageUrl: `${PHOTO}38695a83-be4f-4aa7-b671-3d93e7f032f3.jpg`, options: FOOD },
  { id: "fries", name: "薯條", price: 120, categoryId: "light", imageUrl: `${PHOTO}24c26986-adc1-4a0d-b9ff-1e37a1ca2f75.jpg`, options: [] },
];

export const START_LINES: TicketLine[] = [
  { id: "l1", menuId: "latte", name: "拿鐵", qty: 2, unitPrice: 150, options: [COFFEE[0]], note: "", served: true },
  { id: "l2", menuId: "pomelo-tea", name: "蜂蜜柚子茶", qty: 1, unitPrice: 160, options: [], note: "", served: true },
  { id: "l3", menuId: "tiramisu", name: "提拉米蘇", qty: 2, unitPrice: 120, options: [], note: "", served: false },
  { id: "l4", menuId: "brownie", name: "布朗尼", qty: 1, unitPrice: 120, options: [FOOD[0]], note: "", served: false },
];

export const NAV: NavItem[] = [
  { href: "/admin/today", label: "今日", icon: CalendarDays },
  { href: "/admin/floor", label: "包廂", icon: Box },
  { href: "/admin", label: "訂位", icon: CalendarCheck },
  { href: "/admin/payments", label: "付款", icon: DollarSign },
  { href: "/admin/waitlist", label: "等位", icon: ClipboardList },
  { href: "/admin/dashboard", label: "儀表板", icon: LayoutDashboard },
];

// 假設現在 15:25，訂 14:00–16:00，下一組 17:00 進場，平日每小時 300。
export const BOOKING = { startMin: 14 * 60, endMin: 16 * 60, nowMin: 15 * 60 + 25, nextMin: 17 * 60, hourly: 300, deposit: 300 };
