import { BOOKING_ORIGIN, publicPages } from "@/lib/public-site";
import type { MetadataRoute } from "next";

export default function sitemap(): MetadataRoute.Sitemap {
  // Build time is not the modification date of the menu or room rates.
  return Object.keys(publicPages).map((path) => ({ url: new URL(path, BOOKING_ORIGIN).href }));
}
