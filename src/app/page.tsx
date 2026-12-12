import type { Metadata } from "next";
import { unstable_cache } from "next/cache";
import { fetchBranches } from "@/lib/supabase-fetch";
import { storeJsonLd, toStoreInfo, type StoreInfo } from "@/lib/store-info";
import HomeClient from "./HomeClient";

const BASE_URL = "https://sunrise-cafe-six.vercel.app";

export const revalidate = 3600;

export const metadata: Metadata = {
  title: "昇咖啡｜台北大安區包廂租借・線上訂位",
  description: "台北市大安區的咖啡館，提供獨立包廂租借。線上選日期與時段訂位，也能先看菜單。",
  alternates: { canonical: "/" },
};

// Full rows stay on the server; toStoreInfo picks only the public fields before anything is cached or sent.
const loadStores = unstable_cache(
  async () => ((await fetchBranches()) as Record<string, unknown>[]).map(toStoreInfo).filter((s): s is StoreInfo => s !== null),
  ["home-store-info"],
  { revalidate: 3600 }
);

export default async function Page() {
  // The page must open even when the database does not answer; it then shows no address line.
  const stores = await loadStores().catch(() => [] as StoreInfo[]);
  return (
    <>
      {stores.length > 0 && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: storeJsonLd(stores, BASE_URL) }} />}
      <HomeClient stores={stores} />
    </>
  );
}
