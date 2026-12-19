import Image from "next/image";
import Link from "next/link";
import s from "./proto.module.css";

export type MenuCard = {
  name: string; price: number; category: string; imageUrl?: string; short?: string;
  ordered?: number; left?: number; soldOut?: boolean;
};
export type Category = { id: string; name: string };

/** 品項卡格：上面是餐點照片（沒有照片就用大字），下面一條品名＋價格。徽章＝這組已點幾份，「剩 N」＝快賣完。 */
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
          <li key={item.name} className="flex">
            <button type="button" disabled={item.soldOut} aria-label={`${item.name} NT$ ${item.price}${item.ordered ? `，已點 ${item.ordered} 份` : ""}${item.left ? `，剩 ${item.left} 份` : ""}${item.soldOut ? "，賣完了" : ""}`}
              className={`${s.card} flex w-full flex-col text-left`}>
              {/* 固定 4:3，照片載入前後版面不跳 */}
              <span className={`${s.media} relative block aspect-[4/3] w-full overflow-hidden`}>
                {item.imageUrl
                  ? <Image src={item.imageUrl} alt="" fill sizes="(min-width: 1024px) 170px, 33vw" className="object-cover" />
                  : <span className={`${s.round} flex h-full items-center justify-center text-[1.6rem] font-bold lg:text-[2rem]`}>{item.short ?? item.name}</span>}
              </span>
              {item.ordered ? <span aria-hidden className={`${s.badge} ${s.round} absolute right-1.5 top-1.5 flex h-7 min-w-7 items-center justify-center rounded-full px-1.5 text-sm font-bold`}>{item.ordered}</span> : null}
              {item.left ? <span aria-hidden className={`${s.low} absolute left-1.5 top-1.5 rounded-md px-1.5 text-xs font-bold leading-5`}>剩 {item.left}</span> : null}
              {item.soldOut && <span aria-hidden className={`${s.soldOut} absolute left-1.5 top-1.5 rounded-md px-1.5 text-xs font-bold leading-5`}>賣完了</span>}
              <span className={`${s.priceBar} flex flex-1 flex-col gap-0.5 px-2 py-1.5 lg:flex-row lg:items-start lg:justify-between lg:gap-1.5`}>
                <span className="line-clamp-2 min-h-[2.5em] text-[13px] font-semibold leading-tight lg:min-h-0 lg:text-sm">{item.name}</span>
                <span className="shrink-0 self-end text-[15px] font-bold leading-tight lg:self-auto">{item.price}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
