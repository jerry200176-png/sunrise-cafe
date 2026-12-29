import { test, expect } from "@playwright/test";
import { bookingDateOffset } from "./helpers/mock-booking";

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
    await page.route("**/api/my-bookings**", (route) =>
      route.fulfill({
        json: [{
          id: "e2e-res-1", booking_code: "E2E001", room_id: "r1", branch_id: "b1", room_name: "E2E 包廂 A", branch_name: "E2E 測試分店",
          start_time: `${bookingDateOffset(5)}T12:00:00+08:00`, end_time: `${bookingDateOffset(5)}T14:00:00+08:00`,
          status: "confirmed", allowed_actions: ["cancel"],
          total_price: 2000, guest_count: 4, customer_name: "測試客人", deposit_required: false, is_deposit_paid: false,
          created_at: new Date().toISOString(),
        }],
      })
    );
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
  });
});
