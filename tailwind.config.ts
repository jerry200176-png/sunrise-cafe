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
        round: ["var(--font-round)"],
      },
      // 注意：不覆寫 Tailwind 預設 amber/stone（既有頁面大量使用），僅新增品牌專屬色票
      colors: {
        paper: { DEFAULT: "#faf6ef", deep: "#f1e9da" },
        latte: "#e9dcc6",
        ink: { DEFAULT: "#2b2018", soft: "#5c4a3a", faint: "#9a8975" },
        caramel: { DEFAULT: "#c0832f", deep: "#9d6519", glow: "#f0c27a" },
        // #678 木質紙感（溫暖現代）。不用冷藍；綠色加深到文字可讀
        wood: { 900: "#3e2a1e", 800: "#4a3324", 600: "#7a5230", 400: "#a57a52" },
        ticket: { DEFAULT: "#fff8ec", edge: "#efe2c9", stage: "#f4ead8" },
        due: { DEFAULT: "#c8321f", press: "#a8281a" },
        served: "#23784a",
      },
    },
  },
  plugins: [],
} satisfies Config;
