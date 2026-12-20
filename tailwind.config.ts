import type { Config } from "tailwindcss";

export default {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ["var(--font-sans)", "system-ui", "sans-serif"],
        serif: ["var(--font-serif)", "var(--font-display)", "serif"],
        display: ["var(--font-display)", "var(--font-serif)", "serif"],
      },
      // 注意：不覆寫 Tailwind 預設 amber/stone（既有頁面大量使用），僅新增品牌專屬色票
      colors: {
        paper: { DEFAULT: "#faf6ef", deep: "#f1e9da" },
        latte: "#e9dcc6",
        ink: { DEFAULT: "#2b2018", soft: "#5c4a3a", faint: "#9a8975" },
        caramel: { DEFAULT: "#c0832f", deep: "#9d6519", deeper: "#8a5714", press: "#7a4c10", glow: "#f0c27a" },
        // #678 店內點單：綠只給「已送／已到店」，橡木只當細線
        leaf: "#3f6b4b",
        // 只給刪除／取消／改為未付等破壞性動作和錯誤訊息用，不當裝飾（紙色底 5.8:1、paper-deep 5.2:1）
        brick: "#a0442f",
        oak: "#d8bf98",
      },
      // #678 店內點單模板（DESIGN.md §4.1）。src/components/warm 只能用這裡和 Tailwind 預設級距
      fontSize: {
        caption: ["13px", "1.4"],
        body: ["15px", "1.5"],
      },
      boxShadow: {
        card: "0 1px 2px rgb(43 32 24 / 0.05), 0 16px 36px -20px rgb(43 32 24 / 0.28)",
        tile: "0 1px 2px rgb(43 32 24 / 0.05), 0 8px 20px -14px rgb(43 32 24 / 0.25)",
        cta: "0 12px 24px -14px rgb(157 101 25 / 0.9)",
        mark: "inset 3px 0 0 #9d6519",
      },
      backgroundImage: {
        morning: "radial-gradient(ellipse at top right, rgb(240 194 122 / 0.22), transparent 50%)",
      },
    },
  },
  plugins: [],
} satisfies Config;
