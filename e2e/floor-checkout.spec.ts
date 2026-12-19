import { test, expect } from "@playwright/test";
import { seedAdminSession } from "./helpers/admin-session";

// #678 Phase 2：結帳面板換成咖啡廳模板後，延長、點餐、結帳送出的內容要跟以前一樣。假資料。
const T = (hhmm: string) => new Date(`2026-12-20T${hhmm}:00+08:00`).toISOString();
const order = { id: "o-1", paid_at: null, total_amount: 120, order_items: [
  { id: "i1", menu_item_id: "cake", item_name: "提拉米蘇", quantity: 1, unit_price: 120, selected_options: [], special_notes: null, served_at: null }] };
const billing = (end: string, roomFee: number) => ({ start_time: T("13:00"), end_time: end, status: "checked_in", total_price: 1000, is_deposit_paid: true,
  next_start: null, bill: { hours: 2.5, hourlyRate: 400, isWeekend: true, roomFee, foodTotal: 120, foodSettled: false, depositCredit: 500,
    due: roomFee + 120 - 500, refund: 0, bookedRoomFee: null, extensionFee: null } });
const view = { reservation: { customer_name: "測試客人", booking_code: "E2E1", start_time: T("13:00"), status: "checked_in", guest_count: 2 },
  preorder: null, order, settlementsReady: true, billing: billing(T("15:30"), 1000) };

test("結帳面板：延長、點餐、結帳送出的內容不變（#678）", async ({ page, context }) => {
  await seedAdminSession(context);
  await page.clock.setFixedTime(new Date(T("15:00")));
  await page.addInitScript(() => window.localStorage.setItem("sunrise.floor.view", "list"));
  await page.route(/\/api\/branches(\?.*)?$/, (r) => r.fulfill({ json: [{ id: "b1", name: "E2E 店", closed_dates: [] }] }));
  await page.route("**/api/admin/me", (r) => r.fulfill({ json: { role: "owner", branch_ids: null } }));
  await page.route(/\/api\/menu\?/, (r) => r.fulfill({ json: { categories: [{ id: "c1", name: "甜點" }],
    items: [{ id: "cake", category_id: "c1", name: "提拉米蘇", price: 120, image_url: null, is_available: true, options: [] }] } }));
  await page.route(/\/api\/admin\/floor\?/, (r) => r.fulfill({ json: { date: "2026-12-20", generated_at: T("15:00"),
    rooms: [{ id: "r1", name: "森林包廂", type: null, capacity: 6, price_weekday: 300, price_weekend: 400 }],
    reservations: [{ id: "res-1", room_id: "r1", customer_name: "測試客人", booking_code: "E2E1", start_time: T("13:00"), end_time: T("15:30"),
      status: "checked_in", guest_count: 2, total_price: 1000, is_deposit_paid: true }],
    orders: [{ reservation_id: "res-1", total_amount: 120, paid_at: null, item_count: 1, unserved_count: 1 }] } }));
  const posts: Record<string, unknown>[] = [];
  let current = view.billing;
  await page.route("**/api/admin/reservation-orders/res-1", async (r) => {
    if (r.request().method() !== "POST") return r.fulfill({ json: view });
    const body = r.request().postDataJSON() as Record<string, unknown>;
    posts.push(body);
    if (body.action === "extend") current = billing(T("16:00"), 1200);
    return r.fulfill({ json: { billing: current, order } });
  });

  await page.goto("/admin/floor");
  await page.getByRole("button", { name: /森林包廂/ }).click();
  const panel = page.getByRole("complementary", { name: "森林包廂 結帳面板" });
  await expect(panel.getByRole("heading", { name: "測試客人" })).toBeVisible();
  await expect(panel.getByRole("navigation", { name: "菜單種類" })).toBeVisible();

  await panel.getByRole("button", { name: "+30分" }).click();
  await expect.poll(() => posts.length).toBe(1);
  expect(posts[0]).toEqual({ action: "extend", end_time: T("16:00"), expected_end_time: T("15:30") });
  await expect(panel.getByText("13:00 – 16:00")).toBeVisible();

  await panel.getByRole("button", { name: "送了" }).click();
  await expect.poll(() => posts.length).toBe(2);
  expect(posts[1]).toEqual({ action: "serve_item", item_id: "i1" });

  await panel.getByRole("button", { name: "收好錢了，結帳" }).click();
  await panel.getByRole("radio", { name: "刷卡" }).click();
  await panel.getByRole("button", { name: /^確定收到 NT\$/ }).click();
  await expect.poll(() => posts.length).toBe(3);
  expect(posts[2]).toMatchObject({ action: "checkout", expected_due: 820, expected_refund: 0, payment_method: "card" });
});
