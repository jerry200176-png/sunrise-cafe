import type { Metadata } from "next";
import { Example } from "./Example";

// #678 Phase 1 元件範例頁（溫暖現代）。不接 API、不讀資料庫、沒有任何導覽連到這裡；沿用 /admin 登入保護。
// ?drawer=latte 直接打開「拿鐵」明細、?nav=1 打開手機選單：給截圖和檢查用。
export const metadata: Metadata = { title: "訂位詳情（元件範例）", robots: { index: false, follow: false } };

export default async function Prototype678({ searchParams }: { searchParams: Promise<{ drawer?: string; nav?: string }> }) {
  const { drawer, nav } = await searchParams;
  return <Example initialDrawer={drawer ? { kind: "add", menuId: drawer } : null} initialNav={nav === "1"} />;
}
