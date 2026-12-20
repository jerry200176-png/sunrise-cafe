"use client";

import Image from "next/image";

export type MenuCard = {
  id: string; name: string; price: number; categoryId: string;
  imageUrl?: string | null; short?: string; ordered?: number; left?: number; soldOut?: boolean; choices?: boolean;
};

/** 卡片的讀法給螢幕閱讀器：品名、價格、可選口味、已點、剩幾份、賣完。 */
export function cardLabel(item: MenuCard): string {
  return [`${item.name} NT$ ${item.price}`, item.choices ? "可選口味" : "", item.ordered ? `已點 ${item.ordered} 份` : "", item.left ? `剩 ${item.left} 份` : "", item.soldOut ? "賣完了" : ""]
    .filter(Boolean).join("，");
}

/**
 * 品項卡格：上面 4:3 餐點照片（沒有照片就用大字），下面品名＋價格。
 * 徽章＝這組已點幾份；「剩 N」＝快賣完；賣完了＝照片轉灰、不能點。
 */
export function ItemCardGrid({ items, onPick, disabled = false, label = "餐點" }: {
  items: MenuCard[]; onPick: (item: MenuCard) => void; disabled?: boolean; label?: string;
}) {
  if (items.length === 0) return <p className="py-8 text-center text-sm text-ink-soft">這一類目前沒有可以點的。</p>;
  return (
    <ul aria-label={label} className="grid auto-rows-min grid-cols-3 gap-2.5 p-0.5 sm:grid-cols-4 lg:grid-cols-3 lg:gap-3 xl:grid-cols-4">
      {items.map((item) => (
        <li key={item.id} className="flex">
          <button type="button" disabled={disabled || item.soldOut} onClick={() => onPick(item)} aria-label={cardLabel(item)}
            className="group relative flex w-full flex-col overflow-hidden rounded-2xl bg-white text-left shadow-tile ring-1 ring-ink/5 transition-[transform,box-shadow] duration-150 ease-out hover:ring-caramel/40 active:scale-[0.97] disabled:cursor-not-allowed disabled:active:scale-100 motion-reduce:transition-none">
            <span className="relative block aspect-[4/3] w-full overflow-hidden bg-paper-deep group-disabled:opacity-55 group-disabled:grayscale">
              {item.imageUrl
                ? <Image src={item.imageUrl} alt="" fill sizes="(min-width: 1024px) 180px, 33vw" className="object-cover" />
                : <span className="flex h-full items-center justify-center font-serif text-2xl font-normal tracking-widest text-ink-soft lg:text-3xl">{item.short ?? item.name.slice(0, 2)}</span>}
              {item.choices && <span aria-hidden className="absolute bottom-1.5 left-1.5 rounded-full bg-white/95 px-2 text-xs font-medium leading-6 text-ink-soft shadow-sm">可選口味</span>}
            </span>
            {item.ordered ? <span aria-hidden className="absolute right-1.5 top-1.5 rounded-full bg-white/95 px-2 text-xs font-medium leading-6 text-ink shadow-sm">已點 {item.ordered}</span> : null}
            {item.left ? <span aria-hidden className="absolute left-1.5 top-1.5 rounded-full bg-white/95 px-2 text-xs font-medium leading-6 text-caramel-deep shadow-sm ring-1 ring-caramel/50">剩 {item.left}</span> : null}
            {item.soldOut && <span aria-hidden className="absolute left-1.5 top-1.5 rounded-full bg-white/95 px-2 text-xs font-medium leading-6 text-ink-soft shadow-sm">賣完了</span>}
            <span className="flex flex-1 flex-col gap-0.5 px-2.5 pb-2 pt-1.5 lg:flex-row lg:flex-wrap lg:items-baseline lg:gap-x-2 lg:py-2.5">
              <span className="line-clamp-2 text-caption font-medium leading-tight text-ink lg:whitespace-nowrap lg:text-sm">{item.name}</span>
              <span className="mt-auto self-end text-body leading-tight text-ink-soft tabular-nums lg:ml-auto lg:mt-0 lg:self-auto">{item.price}</span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}
