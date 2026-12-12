import { describe, expect, it } from "vitest";
import { sameHoursEveryDay, storeJsonLd, toStoreInfo } from "./store-info";

const row = { name: "昇咖啡 大安店", address: "台北市大安區測試路1號", phone: "0900-000-000", open_time: "10:00:00", close_time: "21:00:00", weekly_hours: null, line_group_id: "secret-group", payment_info: "secret-bank" };

describe("store info for the home page", () => {
  it("shows one line of hours when every day is the same", () => {
    expect(sameHoursEveryDay(toStoreInfo(row)!)).toBe("10:00–21:00");
  });

  it("follows per-weekday hours and leaves a closed day out", () => {
    const store = toStoreInfo({ ...row, weekly_hours: { mon: null, sat: { open: "09:00", close: "22:00" } } })!;
    expect(sameHoursEveryDay(store)).toBeNull();
    const days = JSON.parse(storeJsonLd([store], "https://x.test"))["@graph"][0].openingHoursSpecification;
    expect(days).toHaveLength(6);
    expect(days.find((d: { dayOfWeek: string }) => d.dayOfWeek === "Saturday")).toMatchObject({ opens: "09:00", closes: "22:00" });
  });

  it("never carries internal fields and cannot break out of the script tag", () => {
    const json = storeJsonLd([toStoreInfo({ ...row, name: "</script><b>" })!], "https://x.test");
    expect(json).not.toMatch(/secret|</);
  });

  it("skips a branch without an address", () => {
    expect(toStoreInfo({ ...row, address: null })).toBeNull();
  });
});
