import { describe, expect, it } from "vitest";
import { LINE_BOOK_URL, LINE_QUERY_URL } from "@/lib/line-flex";
import { BOOKING_ORIGIN } from "@/lib/public-site";
import robots from "@/app/robots";
import sitemap from "@/app/sitemap";
import { metadata as home } from "@/app/page";
import { metadata as menu } from "@/app/menu/layout";
import { metadata as book } from "@/app/book/layout";
import { metadata as guide } from "@/app/guide/page";
import { metadata as query } from "@/app/book/query/layout";
import { metadata as success } from "@/app/book/success/layout";
import { metadata as waiting } from "@/app/book/waitlist/layout";
import { metadata as preorder } from "@/app/book/preorder/layout";
import { metadata as visit } from "@/app/book/confirm-visit/layout";

const origin = "https://reserve.sunrisecafes.com";

describe("public discovery", () => {
  it("serves one URL per public page in metadata, social previews and the sitemap", () => {
    const pages = { "/": home, "/menu": menu, "/book": book, "/guide": guide };
    expect(robots().sitemap).toBe(origin + "/sitemap.xml");
    expect(sitemap().map(({ url }) => url).sort()).toEqual(Object.keys(pages).map((p) => origin + p).sort());
    for (const [path, page] of Object.entries(pages)) {
      expect(page.alternates?.canonical).toBe(origin + path);
      expect(page.openGraph?.url).toBe(origin + path);
      expect(page.openGraph?.title).toBe(page.title);
      expect(page.twitter?.title).toBe(page.title);
    }
  });

  it("keeps personal pages out of the sitemap and clears the parent's public metadata", () => {
    for (const page of [query, success, waiting, preorder, visit]) {
      expect(page.alternates).toBeNull();
      expect(page.openGraph).toBeNull();
      expect(page.robots).toMatchObject({ index: false });
    }
  });

  it("sends customers to the booking host, whatever NEXT_PUBLIC_APP_URL says", () => {
    expect(LINE_BOOK_URL).toBe(`${BOOKING_ORIGIN}/book`);
    expect(LINE_QUERY_URL).toBe(`${BOOKING_ORIGIN}/book/query`);
  });
});
