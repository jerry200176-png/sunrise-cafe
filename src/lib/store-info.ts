import { WEEKDAY_KEYS, type WeeklyHours, type WeekdayKey } from "@/lib/branch-hours";

/** What the public home page may show about a branch: nothing internal (LINE, payment) is ever picked. */
export type StoreInfo = { name: string; address: string; phone: string | null; hours: Partial<Record<WeekdayKey, { open: string; close: string }>> };

const hm = (value: unknown) => (typeof value === "string" && /^\d{2}:\d{2}/.test(value) ? value.slice(0, 5) : null);

export function toStoreInfo(row: Record<string, unknown>): StoreInfo | null {
  if (typeof row.name !== "string" || typeof row.address !== "string" || !row.address.trim()) return null;
  const weekly = (row.weekly_hours ?? null) as WeeklyHours | null;
  const hours: StoreInfo["hours"] = {};
  for (const day of WEEKDAY_KEYS) {
    const own = weekly && day in weekly ? weekly[day] : undefined;
    if (own === null) continue; // closed that weekday
    const open = own?.open ?? hm(row.open_time);
    const close = own?.close ?? hm(row.close_time);
    if (open && close) hours[day] = { open, close };
  }
  return { name: row.name, address: row.address.trim(), phone: typeof row.phone === "string" && row.phone.trim() ? row.phone.trim() : null, hours };
}

/** "10:00–21:00" when every day is the same, otherwise null (the booking page shows each day). */
export function sameHoursEveryDay(store: StoreInfo): string | null {
  const days = WEEKDAY_KEYS.map((day) => store.hours[day]);
  const first = days[0];
  return first && days.every((d) => d?.open === first.open && d?.close === first.close) ? `${first.open}–${first.close}` : null;
}

export const mapUrl = (store: StoreInfo) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${store.name} ${store.address}`)}`;

const SCHEMA_DAYS: Record<WeekdayKey, string> = { sun: "Sunday", mon: "Monday", tue: "Tuesday", wed: "Wednesday", thu: "Thursday", fri: "Friday", sat: "Saturday" };

/** schema.org data for search engines; `<` is escaped so a branch name can never close the script tag. */
export function storeJsonLd(stores: StoreInfo[], baseUrl: string): string {
  return JSON.stringify({
    "@context": "https://schema.org",
    "@graph": stores.map((store) => ({
      "@type": "CafeOrCoffeeShop",
      name: store.name,
      alternateName: ["昇昇咖啡", "Sunrise Café"],
      url: baseUrl,
      image: `${baseUrl}/logo.webp`,
      address: { "@type": "PostalAddress", streetAddress: store.address, addressCountry: "TW" },
      ...(store.phone ? { telephone: store.phone } : {}),
      hasMap: mapUrl(store),
      menu: `${baseUrl}/menu`,
      acceptsReservations: `${baseUrl}/book`,
      openingHoursSpecification: WEEKDAY_KEYS.flatMap((day) => {
        const h = store.hours[day];
        return h ? [{ "@type": "OpeningHoursSpecification", dayOfWeek: SCHEMA_DAYS[day], opens: h.open, closes: h.close }] : [];
      }),
    })),
  }).replace(/</g, "\\u003c");
}
