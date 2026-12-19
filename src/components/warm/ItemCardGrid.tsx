"use client";

import Image from "next/image";

export type MenuCard = {
  id: string; name: string; price: number; categoryId: string;
  imageUrl?: string | null; short?: string; ordered?: number; left?: number; soldOut?: boolean;
};

/** 卡片的讀法給螢幕閱讀器：品名、價格、已點、剩幾份、賣完。 */
export function cardLabel(item: MenuCard): string {
  return [`${item.name} NT$ ${item.price}`, item.ordered ? `已點 ${item.ordered} 份` : "", item.left ? `剩 ${item.left} 份` : "", item.soldOut ? "賣完了" : ""]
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
            className="paper-grain group relative flex w-full flex-col overflow-hidden rounded-[14px] border-[1.5px] border-ink/15 text-left transition-[transform,border-color] duration-150 ease-out hover:border-wood-400 active:scale-[0.97] disabled:cursor-not-allowed disabled:active:scale-100 motion-reduce:transition-none">
            <span className="relative block aspect-[4/3] w-full overflow-hidden bg-ticket-edge group-disabled:opacity-55 group-disabled:grayscale">
              {item.imageUrl
                ? <Image src={item.imageUrl} alt="" fill sizes="(min-width: 1024px) 180px, 33vw" className="object-cover" />
                : <span className="flex h-full items-center justify-center font-round text-[1.6rem] font-bold lg:text-[2rem]">{item.short ?? item.name.slice(0, 2)}</span>}
            </span>
            {item.ordered ? <span aria-hidden className="absolute right-1.5 top-1.5 flex h-7 min-w-7 items-center justify-center rounded-full bg-wood-900 px-1.5 font-round text-sm font-bold text-ticket shadow-[0_0_0_2px_#fff8ec]">{item.ordered}</span> : null}
            {item.left ? <span aria-hidden className="absolute left-1.5 top-1.5 rounded-md border-[1.5px] border-due bg-ticket px-1.5 text-xs font-bold leading-5 text-due">剩 {item.left}</span> : null}
            {item.soldOut && <span aria-hidden className="absolute left-1.5 top-1.5 rounded-md bg-ink-soft px-1.5 text-xs font-bold leading-5 text-ticket">賣完了</span>}
            <span className="flex flex-1 flex-col gap-0.5 bg-ticket-edge px-2 py-1.5">
              <span className="line-clamp-2 text-[13px] font-semibold leading-tight lg:text-sm">{item.name}</span>
              <span className="mt-auto self-end text-[15px] font-bold leading-tight">{item.price}</span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}
