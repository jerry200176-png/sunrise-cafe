import { test, expect } from "@playwright/test";
import { bookingDateOffset } from "./helpers/mock-booking";

function mockBooking() {
  return {
    id: "e2e-res-1", booking_code: "E2E001", room_id: "r1", branch_id: "b1", room_name: "E2E 包廂 A", branch_name: "E2E 測試分店",
    start_time: `${bookingDateOffset(5)}T12:00:00+08:00`, end_time: `${bookingDateOffset(5)}T14:00:00+08:00`,
    status: "confirmed", allowed_actions: ["cancel"],
    total_price: 2000, guest_count: 4, customer_name: "測試客人", deposit_required: false, is_deposit_paid: false,
    created_at: new Date().toISOString(),
  };
}

/** 客人自己查詢取消訂位、掃桌上 QR 點餐。API 全部是假資料，不會送到資料庫。 */
test.describe("客人自助（API mock）", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("必選選項沒選不能加入，選了之後購物車顯示數量與金額", async ({ page }) => {
    await page.route("**/api/tables/e2e-table", (route) =>
      route.fulfill({ json: { branch_id: "b1", table_number: "A1", branches: { name: "E2E 測試分店" } } })
    );
    await page.route("**/api/menu?**", (route) =>
      route.fulfill({
        json: {
          categories: [{ id: "c1", name: "咖啡" }],
          items: [
            {
              id: "m1", category_id: "c1", name: "測試拿鐵", description: "假資料", price: 120, is_available: true, image_url: null,
              options: [
                { id: "o1", option_group: "溫度", option_name: "冰", price_delta: 0, set_id: "s1", set: { min_select: 1, max_select: 1 } },
                { id: "o2", option_group: "溫度", option_name: "熱", price_delta: 10, set_id: "s1", set: { min_select: 1, max_select: 1 } },
              ],
            },
          ],
        },
      })
    );

    await page.goto("/order/e2e-table/menu");
    await expect(page.getByRole("button", { name: "咖啡" })).toBeVisible();
    await expect(page.getByText("測試拿鐵")).toBeVisible();
    await page.locator("div.grid button").click();
    await expect(page.getByRole("button", { name: "加入購物車" })).toHaveCount(0);
    await page.getByRole("button", { name: "熱 +$10" }).click();
    await page.getByRole("button", { name: "加入購物車" }).click();
    await expect(page.getByRole("button", { name: /查看購物車/ })).toContainText("$130");
  });

  test("查詢後可取消訂位，要先按確認，完成後從清單移除", async ({ page }, testInfo) => {
    const calls: unknown[] = [];
    await page.route("**/api/my-bookings**", (route) => route.fulfill({ json: calls.length ? [] : [mockBooking()] }));
    await page.route("**/api/cancel-booking", (route) => {
      calls.push(route.request().postDataJSON());
      return route.fulfill({ json: { ok: true } });
    });

    await page.goto("/book/query");
    await page.getByPlaceholder("輸入訂位電話").fill("0912345678");
    await page.getByPlaceholder("訂位代號（6 碼）").fill("E2E001");
    await page.getByRole("button", { name: "查詢" }).click();
    await page.getByRole("button", { name: "取消訂位" }).click();
    await expect(page.getByText("確定要取消此訂位嗎？")).toBeVisible();
    await expect(page.getByText("E2E 包廂 A")).toBeVisible();
    expect(calls).toHaveLength(0);
    await page.screenshot({ path: testInfo.outputPath("cancel-confirm.png"), fullPage: true });
    await page.getByRole("button", { name: "確認取消" }).click();
    await expect(page.getByText("E2E 包廂 A")).toHaveCount(0);
    expect(calls).toEqual([{ id: "e2e-res-1", booking_code: "E2E001", phone: "0912345678" }]);
    const success = page.getByRole("status").filter({ hasText: "訂位 E2E001 已取消" });
    await expect(success).toBeInViewport();
    await expect(page.getByText("找不到訂位紀錄")).toHaveCount(0);
    await page.screenshot({ path: testInfo.outputPath("cancel-success.png"), fullPage: true });

    await page.getByRole("button", { name: "查詢" }).click();
    await expect(page.getByText("找不到訂位紀錄")).toBeVisible();
    await expect(page.getByRole("link", { name: "改去訂位" })).toBeVisible();
    await expect(success).toHaveCount(0);
  });

  test("日期查到多筆，連按確認只送一次，其他訂位可操作，切換模式清掉提示", async ({ page }, testInfo) => {
    const calls: unknown[] = [];
    const second = { ...mockBooking(), id: "e2e-res-2", booking_code: "E2E002", room_name: "E2E 包廂 B" };
    await page.route("**/api/my-bookings**", (route) => route.fulfill({ json: [mockBooking(), second] }));
    let release!: () => void;
    const pending = new Promise<void>((resolve) => { release = resolve; });
    await page.route("**/api/cancel-booking", async (route) => {
      calls.push(route.request().postDataJSON());
      await pending;
      return route.fulfill({ json: { ok: true } });
    });
    await page.goto("/book/query");
    await page.getByPlaceholder("輸入訂位電話").fill("0912345678");
    await page.getByRole("button", { name: "忘記訂位代號？" }).click();
    await page.getByLabel("訂位日期").fill(bookingDateOffset(5));
    await page.getByRole("button", { name: "查詢", exact: true }).click();
    await page.getByRole("button", { name: "取消訂位" }).last().click();
    await page.getByRole("button", { name: "確認取消" }).evaluate((button) => {
      (button as HTMLButtonElement).click();
      (button as HTMLButtonElement).click();
    });
    await expect(page.getByRole("button", { name: "取消中…" })).toBeDisabled();
    await expect(page.getByRole("button", { name: "取消訂位" })).toBeDisabled();
    await expect(page.getByRole("button", { name: "查詢" })).toBeDisabled();
    release();
    const success = page.getByText("訂位 E2E002 已取消");
    await expect(success).toBeInViewport();
    await expect(page.getByText("E2E 包廂 A")).toBeVisible();
    await expect(page.getByText("E2E 包廂 B")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "取消訂位" })).toBeEnabled();
    expect(calls).toEqual([{ id: second.id, booking_code: second.booking_code, phone: "0912345678" }]);
    await page.screenshot({ path: testInfo.outputPath("cancel-multiple.png"), fullPage: true });
    await page.getByRole("button", { name: "忘記訂位代號？" }).click();
    await expect(success).toHaveCount(0);
  });

  test("查無符合的訂位（HTTP 404），保留查詢提示及改去訂位入口", async ({ page }) => {
    const error = "找不到符合的訂位，請確認電話與訂位代號";
    await page.route("**/api/my-bookings**", (route) => route.fulfill({ status: 404, json: { error } }));
    await page.goto("/book/query");
    await page.getByPlaceholder("輸入訂位電話").fill("0912345678");
    await page.getByPlaceholder("訂位代號（6 碼）").fill("E2E001");
    await page.getByRole("button", { name: "查詢", exact: true }).click();
    await expect(page.getByRole("alert").filter({ hasText: error })).toBeVisible();
    await expect(page.getByRole("link", { name: "改去訂位" })).toBeVisible();
    await expect(page.getByText("訂位 E2E001 已取消")).toHaveCount(0);
  });

  for (const status of [409, 200]) {
    test(`取消未成功（HTTP ${status}），保留原卡及錯誤，不報成功或查無`, async ({ page }) => {
      await page.route("**/api/my-bookings**", (route) => route.fulfill({ json: [mockBooking()] }));
      await page.route("**/api/cancel-booking", (route) =>
        route.fulfill({ status, json: status === 409 ? { error: "訂位已異動" } : { ok: false } })
      );
      await page.goto("/book/query?token=mock-token");
      await page.getByRole("button", { name: "取消訂位" }).click();
      await page.getByRole("button", { name: "確認取消" }).click();
      await expect(page.getByRole("alert").filter({ hasText: status === 409 ? "訂位已異動" : "取消失敗" })).toBeVisible();
      await expect(page.getByText("E2E 包廂 A")).toBeVisible();
      await expect(page.getByRole("button", { name: "取消訂位" })).toBeEnabled();
      await expect(page.getByText(/訂位 E2E001 已取消|找不到訂位紀錄/)).toHaveCount(0);
    });
  }

  for (const [locale, cancel, confirm, message] of [
    ["en", "Cancel booking", "Yes, cancel", "Booking E2E001 has been cancelled."],
    ["ja", "予約をキャンセル", "キャンセルする", "予約番号 E2E001 の予約をキャンセルしました。"],
  ]) {
    test(`從連結取消後以所選語言顯示訂位代號（${locale}）`, async ({ page }) => {
      await page.addInitScript((lang) => localStorage.setItem("sunrise_locale", lang), locale);
      await page.route("**/api/my-bookings**", (route) => route.fulfill({ json: [mockBooking()] }));
      await page.route("**/api/cancel-booking", (route) => route.fulfill({ json: { ok: true } }));
      await page.goto("/book/query?token=mock-token");
      await page.getByRole("button", { name: cancel, exact: true }).click();
      await page.getByRole("button", { name: confirm, exact: true }).click();
      await expect(page.getByRole("status").filter({ hasText: message })).toBeInViewport();
    });
  }
});
