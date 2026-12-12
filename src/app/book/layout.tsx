import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "線上訂位包廂｜昇咖啡 台北大安",
  description: "選日期、包廂與時段，線上完成訂位。",
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
