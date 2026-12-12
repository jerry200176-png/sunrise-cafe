import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "菜單｜昇咖啡 台北大安",
  description: "昇咖啡的餐點與飲品，不訂位也能先看。",
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
