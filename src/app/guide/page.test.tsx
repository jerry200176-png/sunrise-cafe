import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fetchPublicBranches, fetchRooms } from "@/lib/supabase-fetch";
import { loadRoomGuide } from "@/lib/room-guide";
import GuidePage from "./page";

vi.mock("@/lib/supabase-fetch", () => ({ fetchPublicBranches: vi.fn(), fetchRooms: vi.fn() }));

const store = { id: "daan", name: "昇咖啡 大安店", address: "台北市大安區測試路", deposit_info: "not-public" };
const room = {
  branch_id: store.id, name: "測試包廂", capacity: 4, min_capacity: 1,
  price_weekday: 327, price_weekend: 449, note: "not-public",
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(fetchPublicBranches).mockResolvedValue([{ ...store, id: "elsewhere", name: "其他門市" }, store]);
  vi.mocked(fetchRooms).mockResolvedValue([room]);
});

describe("大安店租借指南", () => {
  it("uses the selected branch's public fields, shows real prices, and never picks the first branch", async () => {
    const html = renderToStaticMarkup(await GuidePage());
    expect(fetchRooms).toHaveBeenCalledWith(store.id, expect.any(AbortSignal));
    for (const value of [store.address, room.name, "327 元", "449 元", "1–4 人"]) expect(html).toContain(value);
    expect(html).not.toContain("not-public");
    expect(html.match(/<h1\b/g)).toHaveLength(1);
    const ld = JSON.parse(html.match(/<script type="application\/ld\+json">(.+?)<\/script>/)![1]);
    expect(ld["@graph"].map((entry: { "@type": string }) => entry["@type"])).toEqual(["Article", "BreadcrumbList", "FAQPage"]);
    for (const entry of ld["@graph"][2].mainEntity) {
      expect(html.split("</script>").at(-1)).toContain(entry.name);
      expect(html.split("</script>").at(-1)).toContain(entry.acceptedAnswer.text);
    }
  });

  it("shows each room, even when similarly named rooms have different prices", async () => {
    vi.mocked(fetchRooms).mockResolvedValue([room, { ...room, name: "包廂二", price_weekday: 419 }]);
    const guide = await loadRoomGuide();
    expect(guide?.rates.map((r) => r.weekday)).toEqual([327, 419]);
  });

  it("keeps the meeting room's rate separate and drops a shared rate if rooms diverge", async () => {
    const rooms = [
      { ...room, name: "包廂1" }, { ...room, name: "包廂2" },
      { ...room, name: "會議室", capacity: 12, price_weekday: 612, price_weekend: 800 },
    ];
    vi.mocked(fetchRooms).mockResolvedValue(rooms);
    const summary = renderToStaticMarkup(await GuidePage()).split("</script>").at(-1)!.replace(/<[^>]+>/g, "");
    expect(summary).toContain("小包廂最多 4 人，每小時 327 元起。");
    expect(summary).toContain("會議室最多 12 人，每小時 612 元起。");
    rooms[1].price_weekday = 418;
    const html = renderToStaticMarkup(await GuidePage());
    expect(html).not.toContain("元起");
    expect(html).toContain("418 元");
  });

  it.each([[], [store, store], [{ ...store, address: "台北市其他區" }], [{ ...store, name: "大安店旁的別店" }]])(
    "does not query rooms if a single store cannot be identified (case %#)", async (...branches) => {
      vi.mocked(fetchPublicBranches).mockResolvedValue(branches);
      expect(await loadRoomGuide()).toBeNull();
      expect(fetchRooms).not.toHaveBeenCalled();
    }
  );

  it.each([
    { branch_id: "other" }, { price_weekday: null }, { price_weekday: "300" }, { price_weekend: -1 },
    { price_weekday: 0 }, { min_capacity: 5 }, { capacity: 2.5 }, { name: "" }, { price_weekend: NaN },
  ])("never presents incomplete or cross-store data (case %#)", async (invalid) => {
    vi.mocked(fetchRooms).mockResolvedValue([room, { ...room, name: "另一間", ...invalid }]);
    expect(await loadRoomGuide()).toBeNull();
  });

  it("escapes catalogue text and keeps it out of JSON-LD", async () => {
    vi.mocked(fetchRooms).mockResolvedValue([{ ...room, name: "</script><script>unsafe()</script>" }]);
    const html = renderToStaticMarkup(await GuidePage());
    expect(html).toContain("&lt;script&gt;unsafe()");
    expect(html).not.toContain("<script>unsafe()");
  });

  it("keeps reservation and store links during an outage without inventing rates", async () => {
    vi.mocked(fetchRooms).mockRejectedValue(new Error("not-public"));
    const html = renderToStaticMarkup(await GuidePage());
    expect(html).toContain("暫時讀不到完整價目");
    expect(html).toContain('href="/book"');
    expect(html).toContain('href="https://www.sunrisecafes.com/store"');
    expect(html).not.toMatch(/not-public|元起|<table/);
  });
});
