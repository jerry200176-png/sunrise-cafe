import { describe, expect, it } from "vitest";
import { buildHalfHourSlots } from "./slot-grid";
import {
  STARTS_PER_PAGE,
  confirmMessage,
  dayFullMessage,
  durationsMessage,
  parseBookingPostback,
  roomsMessage,
  startsMessage,
} from "./line-booking-menu";

const ROOM = "11111111-2222-4333-8444-555555555555";
const BRANCH = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const room = { id: ROOM, branch_id: BRANCH, name: "A 包廂", capacity: 8, min_capacity: 4, price_weekday: 300, price_weekend: 400 };
// 2026-11-25 is a Wednesday; open 08:00–22:00 Taipei.
const DATE = "2026-11-25";
const day = (blocked: { start_time: string; end_time: string }[] = []) =>
  buildHalfHourSlots({ dayStartIso: "2026-11-25T00:00:00.000Z", dayEndIso: "2026-11-25T14:00:00.000Z", blocked, isToday: false });

type Quick = { action: { label: string; data?: string } };
const quickItems = (m: Record<string, unknown> | null) => ((m?.quickReply as { items: Quick[] }).items);

describe("parseBookingPostback", () => {
  it("reads each step", () => {
    expect(parseBookingPostback("a=book")).toEqual({ a: "book" });
    expect(parseBookingPostback(`a=book&b=${BRANCH}`)).toEqual({ a: "book", b: BRANCH });
    expect(parseBookingPostback("a=mine")).toEqual({ a: "mine" });
    expect(parseBookingPostback(`a=date&r=${ROOM}`, DATE)).toEqual({ a: "date", r: ROOM, d: DATE, o: 0 });
    expect(parseBookingPostback(`a=date&r=${ROOM}&d=${DATE}&o=12`)).toEqual({ a: "date", r: ROOM, d: DATE, o: 12 });
    expect(parseBookingPostback(`a=dur&r=${ROOM}&d=${DATE}&t=2026-11-25T06%3A00%3A00.000Z&h=2.5`)).toEqual({
      a: "dur", r: ROOM, d: DATE, t: "2026-11-25T06:00:00.000Z", h: 2.5,
    });
  });

  it("rejects anything it cannot trust", () => {
    expect(parseBookingPostback("")).toBeNull();
    expect(parseBookingPostback("a=date&r=not-a-uuid", DATE)).toBeNull();
    expect(parseBookingPostback(`a=date&r=${ROOM}`)).toBeNull(); // no date picked
    expect(parseBookingPostback(`a=start&r=${ROOM}&d=${DATE}&t=soon`)).toBeNull();
    expect(parseBookingPostback(`a=dur&r=${ROOM}&d=${DATE}&t=2026-11-25T06:00:00.000Z&h=9`)).toBeNull();
    expect(parseBookingPostback(`a=dur&r=${ROOM}&d=${DATE}&t=2026-11-25T06:00:00.000Z&h=2.25`)).toBeNull();
  });
});

describe("startsMessage", () => {
  it("pages start times within LINE limits and round-trips its own buttons", () => {
    const first = quickItems(startsMessage(room, DATE, day(), 0));
    expect(first).toHaveLength(STARTS_PER_PAGE + 1);
    expect(first[0].action.label).toBe("08:00");
    for (const item of first) {
      expect(item.action.label.length).toBeLessThanOrEqual(20);
      expect(item.action.data!.length).toBeLessThanOrEqual(300);
      expect(parseBookingPostback(item.action.data!)).not.toBeNull();
    }
    expect(parseBookingPostback(first[first.length - 1].action.data!)).toMatchObject({ a: "date", o: STARTS_PER_PAGE });
    // 08:00–22:00 fits 25 two-hour starts; from the 24th on there is one left and no "more" button.
    expect(quickItems(startsMessage(room, DATE, day(), 24))).toHaveLength(1);
  });

  it("a wrong tap can be changed at the next step without scrolling back", () => {
    const dates = { min: DATE, max: "2026-12-25" };
    const labels = (m: Parameters<typeof quickItems>[0]) => quickItems(m).map((i) => i.action.label);
    const starts = quickItems(startsMessage(room, DATE, day(), 0, dates));
    expect(starts).toHaveLength(13); // LINE's limit: 11 times + 更晚的時段 + 換一天
    expect(starts[12].action).toMatchObject({ type: "datetimepicker", label: "換一天" });
    const blocked = [{ start_time: "2026-11-25T05:00:00.000Z", end_time: "2026-11-25T07:00:00.000Z" }];
    const durations = durationsMessage(room, DATE, "2026-11-25T02:00:00.000Z", day(blocked), dates);
    expect(labels(durations).slice(-2)).toEqual(["改開始時間", "換一天"]);
    expect(quickItems(durationsMessage(room, DATE, "2026-11-25T02:00:00.000Z", day(), dates)).length).toBeLessThanOrEqual(13); // a free day
    const confirm = confirmMessage({ branch: { id: BRANCH, name: "大安店" }, room, date: DATE, start: "2026-11-25T06:00:00.000Z", hours: 2, lineUserId: "U", dates });
    expect(labels(confirm)).toEqual(["改時長", "改開始時間", "換一天", "換包廂"]);
    for (const i of quickItems(confirm)) if (i.action.data && i.action.label !== "換一天") expect(parseBookingPostback(i.action.data)).not.toBeNull();
    const back = quickItems(durations).find((i) => i.action.label === "改開始時間")!;
    expect(parseBookingPostback(back.action.data!)).toEqual({ a: "date", r: ROOM, d: DATE, o: 0 });
  });

  it("offers nothing when no 2-hour window is free", () => {
    const blocked = [{ start_time: "2026-11-25T01:30:00.000Z", end_time: "2026-11-25T12:30:00.000Z" }];
    expect(startsMessage(room, DATE, day(blocked), 0)).toBeNull();
  });
});

describe("durationsMessage", () => {
  it("only offers durations that fit before the next booking", () => {
    const blocked = [{ start_time: "2026-11-25T05:00:00.000Z", end_time: "2026-11-25T07:00:00.000Z" }]; // 13:00–15:00
    const items = quickItems(durationsMessage(room, DATE, "2026-11-25T02:00:00.000Z", day(blocked))); // from 10:00
    expect(items.slice(0, 3).map((i) => parseBookingPostback(i.action.data!))).toMatchObject([{ h: 2 }, { h: 2.5 }, { h: 3 }]);
    expect(items[3].action.label).toBe("改開始時間");
    expect(items[0].action.label).toContain("12:00");
    expect(durationsMessage(room, DATE, "2026-11-25T04:00:00.000Z", day(blocked))).toBeNull(); // 12:00 has 1h left
  });
});

describe("confirmMessage", () => {
  it("links to /book with the choice prefilled and shows the server price formula", () => {
    const message = confirmMessage({
      branch: { id: BRANCH, name: "大安店" }, room, date: DATE, start: "2026-11-25T06:00:00.000Z", hours: 2.5, lineUserId: "U-guest",
    });
    const json = JSON.stringify(message);
    expect(json).toContain("NT$750"); // weekday 300 × 2.5h
    expect(json).toContain("14:00–16:30");
    const uri = json.match(/"uri":"([^"]+\/book\?[^"]+)"/)![1];
    const q = new URL(uri).searchParams;
    expect(Object.fromEntries(q)).toMatchObject({
      branchId: BRANCH, roomId: ROOM, date: DATE, start: "2026-11-25T06:00:00.000Z", duration: "2.5", line_user_id: "U-guest", roomName: "A 包廂",
    });
  });
});

describe("roomsMessage", () => {
  it("shows the room photo when it is an https JPEG or PNG, and leaves other addresses out", () => {
    const hero = (image_url: string | null) =>
      (roomsMessage("大安店", [{ ...room, image_url }], { min: "2026-11-20", max: "2026-12-20" }) as { contents: { contents: { hero?: { url: string } }[] } }).contents.contents[0].hero;
    expect(hero("https://x.supabase.co/storage/v1/object/public/rooms/a.JPG")?.url).toMatch(
      /^https:\/\/[^/]+\/_next\/image\?url=https%3A%2F%2Fx\.supabase\.co%2Fstorage%2Fv1%2Fobject%2Fpublic%2Frooms%2Fa\.JPG&w=640&q=75$/);
    expect(hero("https://x.supabase.co/rooms/a.png?v=2")).toBeDefined();
    expect(hero("https://bad host:99999/a.jpg")?.url).not.toContain(" ");
    expect(hero("https://x.supabase.co/rooms/a.webp")).toBeUndefined();
    expect(hero("http://x.supabase.co/rooms/a.jpg")).toBeUndefined();
    expect(hero(null)).toBeUndefined();
  });

  it("caps the carousel at 12 rooms and bounds the date picker", () => {
    const rooms = Array.from({ length: 15 }, (_, i) => ({ ...room, name: `包廂 ${i}` }));
    const message = roomsMessage("大安店", rooms, { min: "2026-11-20", max: "2026-12-20" }) as { contents: { contents: unknown[] } };
    expect(message.contents.contents).toHaveLength(12);
    expect(JSON.stringify(message.contents.contents[0])).toContain('"type":"datetimepicker"');
    expect(JSON.stringify(message.contents.contents[0])).toContain('"min":"2026-11-20","max":"2026-12-20"');
  });
});

describe("dayFullMessage", () => {
  it("offers another day but no waitlist while it is hidden (#685)", () => {
    const labels = quickItems(dayFullMessage(room, DATE, { min: DATE, max: "2026-12-25" }, false) as Record<string, unknown>).map((q) => q.action.label);
    expect(labels).toContain("換一天");
    expect(labels).not.toContain("排候補");
  });
});
