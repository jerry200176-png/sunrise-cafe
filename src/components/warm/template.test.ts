import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// 「設計好的模板要固定」（#678）：店內點單元件只能用 DESIGN.md §4.1 / tailwind.config.ts 的 token。
// 版面用的 grid-cols-[…]、aspect-[…]、transition-[…] 可以；顏色、字級、圓角、陰影、間距、粗字不行。
const RULES: Array<[string, RegExp]> = [
  ["raw colour (hex / rgb / hsl)", /#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?)\(/],
  ["off-scale font size", /\btext-\[/],
  ["off-scale radius", /\brounded(?:-[a-z]{1,2})?-\[/],
  ["one-off shadow", /\bshadow-\[/],
  ["off-scale spacing", /\b-?(?:p|px|py|pt|pb|pl|pr|m|mx|my|mt|mb|ml|mr|gap|gap-x|gap-y|space-x|space-y)-\[/],
  ["heavy weight (template uses normal / medium)", /\bfont-(?:semibold|bold|extrabold|black)\b/],
];

const dir = __dirname;
const files = readdirSync(dir).filter((f) => f.endsWith(".tsx") && !f.includes(".test."));

describe("warm components stick to the template tokens", () => {
  it("has components to check", () => expect(files.length).toBeGreaterThanOrEqual(7));
  for (const file of files) {
    it(file, () => {
      const hits = readFileSync(join(dir, file), "utf8").split("\n").flatMap((line, i) =>
        line.trim().startsWith("//") || line.trim().startsWith("*") ? [] : RULES.filter(([, re]) => re.test(line)).map(([what]) => `${file}:${i + 1} ${what}`));
      expect(hits).toEqual([]);
    });
  }
});
