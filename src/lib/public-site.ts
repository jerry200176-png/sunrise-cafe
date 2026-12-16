import type { Metadata } from "next";

// Only public discovery links use this host. Keep session, payment and callback URLs independent.
export const BOOKING_ORIGIN = "https://reserve.sunrisecafes.com";
export const MAIN_SITE = "https://www.sunrisecafes.com";
export const MEETING_PHOTO = "/daan-meeting.jpg";

export const publicPages = {
  "/": {
    title: "昇咖啡大安店｜台北大安區包廂租借、會議室與線上訂位",
    description: "在台北市大安區復興南路一段找聚會或開會空間？查看昇咖啡大安店包廂和會議室的人數、費率與菜單，線上選時段、預約或查詢訂位。",
  },
  "/book": {
    title: "包廂與會議室線上訂位｜昇咖啡大安店",
    description: "線上預約昇咖啡大安店的獨立包廂或會議室。選擇日期、空間和可訂時段，確認人數、使用時間與包廂費，再填寫聯絡資料。",
  },
  "/menu": {
    title: "昇咖啡大安店菜單｜咖啡、飲品與餐點",
    description: "想先看看昇咖啡大安店有什麼？線上瀏覽咖啡、飲品與餐點，和一起開會或聚會的朋友分享菜單，還沒訂包廂也可以看。",
  },
  "/guide": {
    title: "台北大安區包廂與會議室租借指南｜昇咖啡大安店人數、費率與訂位",
    description: "比較昇咖啡大安店各包廂與會議室可容納的人數、平日與週末每小時費率，了解現場設備、門市位置和線上訂位查詢方式。",
  },
} as const;

export function pageMetadata(path: keyof typeof publicPages): Metadata {
  const page = publicPages[path];
  const url = new URL(path, BOOKING_ORIGIN).href;
  const image = path === "/guide" ? MEETING_PHOTO : "/logo.webp";
  return {
    ...page,
    alternates: { canonical: url },
    openGraph: {
      ...page, url, siteName: "昇咖啡 Sunrise Café", locale: "zh_TW",
      type: path === "/guide" ? "article" : "website",
      images: [{ url: BOOKING_ORIGIN + image, alt: path === "/guide" ? "昇咖啡大安店會議室" : "昇咖啡" }],
    },
    twitter: {
      ...page, card: path === "/guide" ? "summary_large_image" : "summary",
      images: [BOOKING_ORIGIN + image],
    },
  };
}
