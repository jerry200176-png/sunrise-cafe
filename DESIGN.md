# 昇咖啡 DESIGN.md

> 供 AI agent 與開發者參考的設計系統文件，產出視覺一致的 UI。
> 格式參考 [VoltAgent/awesome-design-md](https://github.com/VoltAgent/awesome-design-md)。

## 1. Visual Atmosphere（視覺氛圍）

一間沐浴在晨光裡的精品咖啡館。溫暖、安靜、不急躁。**Warm Artisan Editorial**：
奶油紙感的底、濃縮咖啡般的墨色、灑落的焦糖晨光。留白慷慨、襯線標題帶手作溫度、
互動克制而細緻。避免冷調、避免科技感、避免高彩度。

## 2. Color System（色彩）

| Token | Hex | 角色 |
|---|---|---|
| `paper` | `#faf6ef` | 主背景（紙） |
| `paper-deep` | `#f1e9da` | 次要表面、按鈕底 |
| `latte` | `#e9dcc6` | 分隔、淡色塊 |
| `ink` | `#2b2018` | 主文字（濃縮咖啡墨） |
| `ink-soft` | `#5c4a3a` | 次要文字 |
| `ink-faint` | `#9a8975` | 輔助說明、footer |
| `caramel` | `#c0832f` | 主 accent（焦糖） |
| `caramel-deep` | `#9d6519` | accent 深色、文字上的 accent |
| `caramel-glow` | `#f0c27a` | 晨光光暈 |

- 以 CSS 變數定義於 `globals.css`，並映射至 Tailwind（`text-ink`、`bg-paper`、`text-caramel-deep`…）。
- **不覆寫** Tailwind 預設 `amber` / `stone`（後台與訂位頁大量沿用）。
- 主行動用焦糖漸層 `linear-gradient(135deg,#b5742c,#9d6519)`，其餘用紙白卡片。

- 店內點單（#678）另加 `caramel-deeper` `#8a5714`（小字強調、按鈕漸層尾端）、`caramel-press` `#7a4c10`（按下）、`leaf` `#3f6b4b`（只給已送／已到店）、`oak` `#d8bf98`（淺橡木，只當細線）。完整模板見 §4.1。

## 3. Typography（字體層級）

| 用途 | 字體 | 來源 |
|---|---|---|
| 拉丁顯示／品牌字 | **Fraunces**（柔潤光學襯線） | `--font-display` |
| 中文標題 | **Noto Serif TC** | `--font-serif` |
| 內文 | **Noto Sans TC** | `--font-sans` |

- 品牌中文字（昇咖啡）大字 + 寬字距 `tracking-[0.3em]`。
- 英文小標 small-caps 風格：`uppercase tracking-[0.4em]`。
- 標題一律襯線（`h1/h2/h3` 預設套 `--font-serif`），內文無襯線。

## 4. Components（元件）

- **主要按鈕**：焦糖漸層、圓角 `rounded-[1.5rem]`、暖色投影、hover 上浮 `-translate-y-0.5` + `active:scale-[0.985]`；左側圓形圖示、右側箭頭放在獨立圓形巢狀容器（button-in-button）。
- **次要按鈕**：紙白半透明 `bg-white/55`、細邊 `border-ink/10`、輕微 blur、hover 邊框轉焦糖。
- **首頁服務列**：不使用三欄等寬 icon 卡。改為下方摺疊的**不對稱列表**（編號 + 圖示 + 襯線標題），略作橫向偏移打破對稱。
- 圖示統一用 lucide-react，線重 1.5（既有依賴；新專案可評估 Phosphor，但本站不混用）。

### 4.1 店內點單模板（#678，固定，不要每頁重做）

負責人 2026-12-19：「你設計好模板要固定」。白天精品咖啡廳：亮、留白、照片當主色。**唯一出處**：本節＋`tailwind.config.ts`；`src/components/warm/`（含子資料夾、.ts/.tsx/.css）只能用這些 token：`template.test.ts` 用允許清單檢查，清單外的顏色（例如 `bg-red-500`、`text-stone-400`）、字級、圓角、陰影、hex／rgb、`style=`、任意間距 `[…]`、粗字都會失敗（版面用的 `grid-cols-[…]`、`aspect-[…]` 可以）。

| 類別 | Token | 用在哪 |
|---|---|---|
| 底色 | `bg-paper` ＋ `bg-morning`（右上淡淡晨光） | 整頁 |
| 表面 | `bg-white`（卡片）、`bg-paper`（要收區）、`bg-paper-deep`（小標籤、選中的功能列） | |
| 文字 | `text-ink`（主）、`text-ink-soft`（次）；`ink-faint` 不可用在字（不到 4.5:1） | |
| 強調（只有一個） | `caramel-deep`：這組要收金額、結帳鈕（`from-caramel-deep to-caramel-deeper`）、選中的分類；小字用 `caramel-deeper` | 每畫面約 3–5% |
| 危險（只有一個） | `brick` `#a0442f`（淡磚紅，紙色底 5.8:1）：**只給**刪除、取消、拒絕、改為未付這類破壞性動作和錯誤訊息；用字色或細框，不做大面積色塊，不當裝飾 | |
| 狀態 | `leaf`＝已送／已到店；`caramel-deeper`＝待確認／已付訂金；`ink-soft`＝已完成／已取消；一律「形狀＋字」 | |
| 線 | `border-ink/10`、`ring-ink/5`–`ring-ink/15`；`oak` 只當頂列底線 | |
| 字級 | `text-xs`(12) 徽章、`text-caption`(13) 說明、`text-sm`(14)、`text-body`(15) 內文、`text-base`/`text-lg` 按鈕、`text-xl` 區塊標題、`text-2xl` 明細的數量／小計和沒照片的大字、`text-3xl` 客人名、`text-4xl` 要收金額 | |
| 字重 | 只用 `font-normal`、`font-medium`；標題 `font-serif font-medium`；金額 `tabular-nums` | |
| 圓角 | `rounded-full`（按鈕、標籤）、`rounded-xl`（列、選項）、`rounded-2xl`（品項卡、要收區、彈窗按鈕）、`rounded-3xl`（客單卡、菜單區、主按鈕） | |
| 陰影 | `shadow-card`（客單）、`shadow-tile`（品項卡）、`shadow-cta`（結帳鈕）、`shadow-mark`（目前頁面左側焦糖線）、`shadow-sm`（照片上的徽章） | |
| 間距 | Tailwind 4px 級距：卡內 `px-5`/`lg:px-6`、列 `py-1.5`、卡片間 `gap-2.5`/`lg:gap-3`、區塊間 `gap-3`/`lg:gap-4` | |
| 觸控 | 可點的東西至少 44×44（`h-11`、`min-h-11`；主要動作 `min-h-14`） | |

元件規則：
- **TicketPanel**：白卡；表頭（包廂＋狀態、客人、時間、代號、下一組）→ 品項（出餐、品名、數量、金額，金額欄和合計對齊）→ 包廂費／餐費／已付訂金 → `bg-paper` 要收區。訂金是小標籤，不是印章。
- **ItemCardGrid**：照片 4:3 在上（`next/image`），沒照片就用 `font-serif` 大字；徽章是白色小藥丸：`已點 N`、`剩 N`（焦糖框）、`可選口味`（要先選甜度等選項）、`賣完了`（照片轉灰、不能點）。
- **CategoryRail**：手機橫向捲動、平板直欄；選中＝焦糖底白字＋`aria-pressed`。
- **DetailDrawer**：用 `AdminModal`；單價、± 數量（1–99）、選項開關（`role="switch"`，開＝焦糖）、備註、小計、加入／改好了／刪掉這項。
- **StatusLegend / StatusMark**：空心圈、實心點、勾、叉＋字。
- **ActionBar**：手機固定在底部；平板在客單下方；只有一顆主按鈕。
- **SideNav**：平板白底直欄、可收合；手機用頂列「選單」打開 `AdminModal`。
- **已套用的正式畫面**（Phase 2）：`RoomCheckoutPanel`、`DepositStatusControl`、`/admin/reservation-orders/[id]`、`ReservationList`、`/admin` 首頁、`AdminShell`、`AdminModal`、`ConfirmDialog`、`DepositPaidDialog`、`AddReservationForm`、`/admin/today`、`/admin/payments`、`/admin/menu`、`/admin/tables`、`/admin/reports`、`/admin/dashboard`；`template.test.ts` 一併檢查。提醒＝`bg-paper-deep`，錯誤＝白底 `brick` 細框＋圖示。訂位列一列只有一顆實心焦糖主按鈕（餐點管理／到店確認），其他是外框次按鈕；編輯／取消／刪除是右側文字小按鈕（取消、刪除用 `brick`）；按鈕不放 emoji。
- 不要：深木框、牛皮紙紋、朱紅、印章、撕線缺口、粗黑字、冷藍、按鈕裡的 emoji。

## 5. Spacing & Grid

- 行動優先單欄 `max-w-md`，桌機放寬至 `max-w-xl`，置中。
- **首頁 hero** 使用 `min-h-[100dvh]`（禁止 `h-screen`），第一視窗只放：品牌、一句標語、一組 CTA；服務說明移到下方。
- 區塊間距大（`mt-10`～`py-6` 列表節奏），段落呼吸感優先於密度。

## 6. Shadow / Depth

- 主行動：暖色長投影 `0_10px_30px_-12px_rgba(157,101,25,0.45)`。
- 卡片：`shadow-sm`，避免硬黑陰影；深度靠暖色與透明度堆疊。

## 7. Motion

- 進場 `.rise`（由下淡入）+ `animation-delay` 交錯（每階 ~80–100ms）。
- 晨光 `.sun-breathe` 緩慢呼吸（9s）。
- 互動使用 `cubic-bezier(0.32,0.72,0,1)`；只 transition 需要的屬性（禁止 `transition-all`）。
- 全部尊重 `prefers-reduced-motion`。

## 8. Texture & Atmosphere

- `body` 疊兩道 radial-gradient 晨光（右上暖、左下淡焦糖）。
- `.grain` 疊極淡 SVG 顆粒雜訊（opacity 0.035），營造紙感。

## 9. Do / Don't

- ✅ 襯線標題、寬字距品牌字、暖色光暈、慷慨留白。
- ✅ 焦糖作為唯一鮮明 accent，其餘維持紙與墨。
- ✅ 觸控目標 ≥44px；底部 sticky 使用 `sticky-bottom-safe`（iOS safe area）。
- ❌ 冷色／藍紫漸層／純黑陰影／高彩度。
- ❌ 用 Inter/Roboto/系統字當標題；標題請用襯線。

## 10. Agent Quick Prompt

> 「昇咖啡」風格：奶油紙底 `#faf6ef`、咖啡墨字 `#2b2018`、焦糖 accent `#c0832f`，
> 標題用 Noto Serif TC / Fraunces 襯線、內文 Noto Sans TC，暖色晨光光暈 + 細顆粒紙紋，
> 留白大、互動克制、進場由下淡入交錯。溫暖手作，不要科技冷調。

## 11. Anti-Slop Audit（Hallmark-inspired）

改 UI 前後可跑 `npm run design:audit`。規則參考 [Nutlope/hallmark](https://github.com/Nutlope/hallmark)，但**品牌以本文件為準**，不用 Hallmark 預設 theme。

### 必須為「否」的檢查項（subset）

| # | 問自己 | 昇咖啡正確做法 |
|---|--------|----------------|
| 1 | 標題是否用 Inter/Roboto/Poppins？ | Fraunces / Noto Serif TC |
| 2 | 是否有紫藍漸層或 `bg-clip-text` 漸層標題？ | 焦糖實色或暖色漸層（僅按鈕） |
| 3 | 是否三欄等寬 icon 卡網格？ | 打破對稱；單欄或不等寬 |
| 4 | 是否 `transition-all`？ | 只 transition 需要的屬性 |
| 5 | 互動是否用 `blue-600` 等冷色？ | caramel / stone / amber |
| 6 | 是否純 `#000` / `#fff` 大面積底？ | paper / ink tokens |
| 7 | 是否 emoji 當功能圖示？ | lucide-react，stroke 1.5 |

### 允許的例外

- **後台** `/admin/*` 可沿用 Tailwind `stone` / `amber`（營運密度優先）。共用殼層：`src/components/admin/AdminShell.tsx`（sticky header + 底部場控導覽）。
- **訂位表單**內部元件逐步對齊焦糖色，不必一次大改。

採用決策全文：[`docs/internal/design/HALLMARK_ADOPTION.md`](docs/internal/design/HALLMARK_ADOPTION.md)
