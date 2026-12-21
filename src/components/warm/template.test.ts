import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

// 「設計好的模板要固定」（#678）：src/components/warm 底下每個檔案（含子資料夾、.ts/.tsx/.css）
// 只能用 DESIGN.md §4.1 的 token。採允許清單：清單外的顏色、字級、圓角、陰影都算違規。
// 版面用的 grid-cols-[…]、aspect-[…]、transition-[…]、flex-[…] 可以。
const COLORS = new Set(["white", "transparent", "current", "inherit", "paper", "paper-deep", "latte", "ink", "ink-soft",
  "caramel", "caramel-deep", "caramel-deeper", "caramel-press", "caramel-glow", "leaf", "oak", "brick"]);
const SIZES = new Set(["xs", "caption", "sm", "body", "base", "lg", "xl", "2xl", "3xl", "4xl"]);
const RADII = new Set(["full", "xl", "2xl", "3xl", "none"]);
const SHADOWS = new Set(["card", "tile", "cta", "mark", "sm", "none"]);
// 這些前綴後面除了顏色，也可能是「不是顏色」的值；列在這裡的不是顏色，其他一律要是 COLORS 裡的 token。
const NOT_COLOR: Record<string, RegExp> = {
  text: /^(left|right|center|justify|start|end|ellipsis|clip|wrap|nowrap|balance|pretty)$/,
  bg: /^(morning|none|cover|contain|center|top|bottom|fixed|local|scroll|no-repeat|repeat(-[xy])?|clip-\w+|origin-\w+|gradient-to-(t|tr|r|br|b|bl|l|tl))$/,
  border: /^([tblrxyse]|\d+|[tblrxyse]-\d+|solid|dashed|dotted|double|none|hidden|collapse|separate)$/,
  ring: /^(\d+|inset|offset-\d+)$/,
  outline: /^(none|\d+|offset-\d+|dashed|dotted|double)$/,
  divide: /^([xy](-\d+|-reverse)?|solid|dashed|dotted|double|none)$/,
  stroke: /^\d+$/,
  from: /^\d+%$/, via: /^\d+%$/, to: /^\d+%$/,
};
const COLOR_PREFIX = /^(text|bg|border(?:-[tblrxyse])?|ring|outline|divide|from|via|to|fill|stroke|placeholder|decoration|accent|caret)-(.+)$/;
const ARBITRARY_SPACING = /^(p[xytblr]?|m[xytblr]?|gap(-[xy])?|space-[xy])-\[/;

export function templateViolations(source: string): string[] {
  const hits: string[] = [];
  // 純數字的 #444 是 issue 編號；放在引號／括號裡、或帶 a–f 字母的才算顏色
  if (/#(?=[0-9a-fA-F]*[a-fA-F])[0-9a-fA-F]{3,8}\b|["'`[(]#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?|oklch|color-mix)\(/.test(source)) hits.push("raw colour (hex / rgb / hsl)");
  if (/\bstyle\s*=/.test(source)) hits.push("inline style= (use template classes)");
  for (const raw of source.replace(/transition-\[[^\]]*\]/g, "").split(/[\s"'`{}()?,;<>=+|&]+/)) {
    const token = raw.split(":").pop()!.replace(/^[!-]+/, "");
    if (!token) continue;
    if (/^font-(semibold|bold|extrabold|black)$/.test(token)) hits.push(`${token}: template uses normal / medium`);
    if (ARBITRARY_SPACING.test(raw.split(":").pop()!)) hits.push(`${token}: off-scale spacing`);
    const radius = token.match(/^rounded(?:-(?:[tblrse]|tl|tr|bl|br|ss|se|es|ee))?(?:-(.+))?$/);
    if (radius && !RADII.has(radius[1] ?? "")) hits.push(`${token}: radius not in §4.1`);
    const shadow = token.match(/^shadow(?:-(.+))?$/);
    if (shadow && !SHADOWS.has(shadow[1] ?? "")) hits.push(`${token}: shadow not in §4.1`);
    const color = token.match(COLOR_PREFIX);
    if (!color) continue;
    const prefix = color[1].startsWith("border") ? "border" : color[1];
    const value = color[2].replace(/\/[\w.]+$/, "");
    if (prefix === "text" && (/^(\d?xl|xs|sm|base|lg|caption|body|\d+xl)$/.test(value) || value.startsWith("["))) {
      if (!SIZES.has(value)) hits.push(`${token}: font size not in §4.1`);
      continue;
    }
    if (NOT_COLOR[prefix]?.test(color[2])) continue;
    if (!COLORS.has(value)) hits.push(`${token}: colour is not a template token`);
  }
  return hits;
}

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => entry.isDirectory()
    ? walk(join(dir, entry.name))
    : /\.(tsx?|css)$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [join(dir, entry.name)] : []);
}

const files = walk(__dirname);

// Phase 2：已換成模板的正式畫面也要守住。檔案裡有 warm:start／warm:end 的，只檢查那幾段（其餘還沒換）。
const SCREENS = ["../admin/RoomCheckoutPanel.tsx", "../admin/DepositStatusControl.tsx", "../admin/DepositPaidDialog.tsx",
  "../ReservationList.tsx", "../ConfirmDialog.tsx", "../AdminModal.tsx", "../AddReservationForm.tsx",
  "../../app/admin/reservation-orders/[id]/page.tsx", "../../app/admin/page.tsx", "../admin/AdminShell.tsx",
  "../../app/admin/today/page.tsx", "../../app/admin/payments/page.tsx", "../../app/admin/menu/page.tsx",
  "../../app/admin/tables/page.tsx", "../../app/admin/reports/page.tsx", "../../app/admin/dashboard/page.tsx",
  "../../app/admin/login/page.tsx"].map((file) => join(__dirname, file));
export function templatedPart(source: string): string {
  const parts = source.match(/warm:start[\s\S]*?warm:end/g);
  return parts ? parts.join("\n") : source;
}

describe("warm components stick to the template tokens", () => {
  it("finds every component file, including subfolders", () => expect(files.length).toBeGreaterThanOrEqual(7));
  for (const file of files) {
    it(relative(__dirname, file), () => expect(templateViolations(readFileSync(file, "utf8"))).toEqual([]));
  }
  for (const file of SCREENS) {
    it(`screen ${relative(join(__dirname, "../.."), file)}`, () => expect(templateViolations(templatedPart(readFileSync(file, "utf8")))).toEqual([]));
  }
  it("checks only the marked part of a half-converted screen", () => {
    expect(templatedPart("bg-red-500 {/* warm:start */} bg-paper {/* warm:end */} bg-red-500")).toBe("warm:start */} bg-paper {/* warm:end");
  });
  it("catches each kind of violation", () => {
    expect(templateViolations(`<b className="bg-red-500" />`)).toEqual(["bg-red-500: colour is not a template token"]);
    expect(templateViolations(`<b className="text-stone-400" />`)).toEqual(["text-stone-400: colour is not a template token"]);
    expect(templateViolations(`<b style={{ color: "red" }} />`)).toEqual(["inline style= (use template classes)"]);
    expect(templateViolations(`<b className="lg:text-5xl rounded-lg shadow" />`)).toEqual([
      "text-5xl: font size not in §4.1", "rounded-lg: radius not in §4.1", "shadow: shadow not in §4.1"]);
    expect(templateViolations(`// #c8321f\n<b className="text-[13px] font-bold" />`)).toHaveLength(3);
    expect(templateViolations(`<b className="bg-[#444]" />`)).toContain("raw colour (hex / rgb / hsl)");
    expect(templateViolations(`const c = "#444";`)).toEqual(["raw colour (hex / rgb / hsl)"]);
    expect(templateViolations(`{/* 餐費 0 元（#447 P2-2） */}`)).toEqual([]);
    expect(templateViolations(`<b className="border-t border-ink/10 ring-1 ring-ink/5 text-left bg-white/95 hover:to-caramel-press text-caption" />`)).toEqual([]);
  });
});
