import Link from "next/link";
import s from "./proto.module.css";

export type MenuCard = { name: string; short?: string; price: number; category: string; ordered?: number; left?: number; soldOut?: boolean };
export type Category = { id: string; name: string };

/** 品項卡格：沒有照片就用大字卡；角落徽章＝這組已點幾份，「剩 N」＝快賣完。 */
export function ItemCardGrid({ items, categories, current, hrefFor }: {
  items: MenuCard[]; categories: Category[]; current: string; hrefFor: (category: string) => string;
}) {
  const shown = current === "all" ? items : items.filter((item) => item.category === current);
  return (
    <section id="menu" aria-labelledby="menu-heading" className={`${s.menu} flex min-h-0 flex-col p-3 lg:p-4`}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <h2 id="menu-heading" className={`${s.round} text-xl font-bold`}>加點</h2>
        <nav aria-label="菜單種類" className="-mx-1 flex gap-2 overflow-x-auto px-1">
          {[{ id: "all", name: "全部" }, ...categories].map((category) => (
            <Link key={category.id} href={hrefFor(category.id)} scroll={false} aria-current={current === category.id ? "page" : undefined}
              className={`${s.tab} flex h-11 shrink-0 items-center px-4 text-[15px] font-medium`}>
              {category.name}
            </Link>
          ))}
        </nav>
      </div>

      <ul className="mt-3 grid min-h-0 flex-1 auto-rows-min grid-cols-3 gap-2.5 overflow-y-auto p-0.5 sm:grid-cols-4 lg:gap-3">
        {shown.map((item) => (
          <li key={item.name}>
            <button type="button" disabled={item.soldOut} aria-label={`${item.name} NT$ ${item.price}${item.ordered ? `，已點 ${item.ordered} 份` : ""}${item.left ? `，剩 ${item.left} 份` : ""}${item.soldOut ? "，賣完了" : ""}`}
              className={`${s.card} flex h-[7.75rem] w-full flex-col text-left lg:h-32`}>
              {item.ordered ? <span aria-hidden className={`${s.badge} ${s.round} absolute right-1.5 top-1.5 flex h-7 min-w-7 items-center justify-center rounded-full px-1.5 text-sm font-bold`}>{item.ordered}</span> : null}
              {item.left ? <span aria-hidden className={`${s.low} absolute left-1.5 top-1.5 rounded-md px-1.5 text-xs font-bold leading-5`}>剩 {item.left}</span> : null}
              {item.soldOut && <span aria-hidden className={`${s.soldOut} absolute left-1.5 top-1.5 rounded-md px-1.5 text-xs font-bold leading-5`}>賣完了</span>}
              <span className="flex flex-1 flex-col items-center justify-center px-2 pt-6 text-center lg:pt-4">
                <span className={`${s.cardName} ${s.round} text-[1.45rem] font-bold leading-none sm:text-[1.7rem] lg:text-[2rem]`}>{item.short ?? item.name}</span>
                {item.short && <span className={`${s.cardName} mt-1.5 text-xs text-[var(--ink-soft)]`}>{item.name}</span>}
              </span>
              <span className={`${s.priceBar} block px-2.5 py-1 text-right text-[15px] font-semibold`}>{item.price}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
