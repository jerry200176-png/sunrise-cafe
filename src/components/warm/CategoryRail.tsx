"use client";

export type RailCategory = { id: string; name: string; count: number };

/**
 * 分類頁籤：平板直向一欄、手機橫向捲動。選中的用品牌焦糖底＋白字（同官網語言切換），
 * 並用 aria-pressed 告訴螢幕閱讀器（不只靠顏色）。
 */
export function CategoryRail({ categories, value, onChange, row = false }: {
  categories: RailCategory[]; value: string; onChange: (id: string) => void;
  /** 放在窄的側邊面板裡：平板也維持橫向一排 */
  row?: boolean;
}) {
  return (
    <nav aria-label="菜單種類" className={`-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 ${row ? "" : "lg:mx-0 lg:flex-col lg:overflow-visible lg:px-0"}`}>
      {categories.map((category) => {
        const on = category.id === value;
        return (
          <button key={category.id} type="button" aria-pressed={on} onClick={() => onChange(category.id)}
            className={`flex h-11 shrink-0 items-center justify-between gap-2 rounded-full px-4 text-body transition-colors duration-150 lg:px-3.5 ${on ? "bg-caramel-deep font-medium text-white" : "bg-white text-ink-soft ring-1 ring-ink/10 hover:text-ink hover:ring-caramel/40"}`}>
            <span className="whitespace-nowrap">{category.name}</span>
            <span className={`min-w-6 rounded-full px-1.5 text-center text-xs leading-5 tabular-nums ${on ? "bg-white text-caramel-deep" : "bg-paper-deep"}`}>{category.count}</span>
          </button>
        );
      })}
    </nav>
  );
}
