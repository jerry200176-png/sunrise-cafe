import { BOOKING_ORIGIN, pageMetadata } from "@/lib/public-site";
import { unstable_cache } from "next/cache";
import { fetchBranches } from "@/lib/supabase-fetch";
import { storeJsonLd, toStoreInfo, type StoreInfo } from "@/lib/store-info";
import HomeClient from "./HomeClient";

export const revalidate = 3600;

export const metadata = pageMetadata("/");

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
      {stores.length > 0 && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: storeJsonLd(stores, BOOKING_ORIGIN) }} />}
      <HomeClient stores={stores} />
    </>
  );
}
