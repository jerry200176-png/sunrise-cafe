"use client";

export type RailCategory = { id: string; name: string; count: number };

/**
 * 分類頁籤：平板直向一欄、手機橫向捲動。每類帶數量徽章，選中的是深木色＋粗字，
 * 並用 aria-pressed 告訴螢幕閱讀器（不只靠顏色）。
 */
export function CategoryRail({ categories, value, onChange }: {
  categories: RailCategory[]; value: string; onChange: (id: string) => void;
}) {
  return (
    <nav aria-label="菜單種類" className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 lg:mx-0 lg:flex-col lg:overflow-visible lg:px-0">
      {categories.map((category) => {
        const on = category.id === value;
        return (
          <button key={category.id} type="button" aria-pressed={on} onClick={() => onChange(category.id)}
            className={`flex h-11 shrink-0 items-center justify-between gap-2 rounded-full border-[1.5px] px-4 text-[15px] transition-colors duration-150 lg:h-12 lg:rounded-2xl lg:px-3 ${on ? "border-wood-900 bg-wood-900 font-bold text-ticket" : "border-ink/15 bg-ticket font-medium text-ink hover:border-wood-400"}`}>
            <span className="whitespace-nowrap">{category.name}</span>
            <span className={`min-w-6 rounded-full px-1.5 text-center text-xs font-bold leading-5 ${on ? "bg-ticket text-wood-900" : "bg-ticket-edge text-ink"}`}>{category.count}</span>
          </button>
        );
      })}
    </nav>
  );
}
