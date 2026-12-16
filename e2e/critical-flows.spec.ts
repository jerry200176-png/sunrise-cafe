import { test, expect } from "@playwright/test";

test.describe("公開頁面", () => {
  test("從首頁查看大安店指南，保留訂位入口，查詢頁不繼承訂位網址", async ({ page }) => {
    await page.goto("/");
    await page.locator('a[href="/guide"]').click();
    await expect(page.getByRole("heading", { level: 1 })).toContainText("租借指南");
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", "https://reserve.sunrisecafes.com/guide");
    await expect(page.getByRole("link", { name: "查看可訂時段" })).toHaveAttribute("href", "/book");
    await expect(page.locator("figure img")).toHaveJSProperty("complete", true);
    await page.getByText("週五晚上算週末嗎？").click();
    await expect(page.locator("details[open] p").filter({ hasText: "週五晚上仍按平日費率" })).toBeVisible();
    await page.getByRole("link", { name: "查詢我的訂位" }).click();
    await expect(page).toHaveURL(/\/book\/query$/);
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
    await expect(page.locator('link[rel="canonical"]')).toHaveCount(0);
  });

  test("首頁可載入", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator("body")).toBeVisible();
  });

  test("訂位查詢頁可載入", async ({ page }) => {
    await page.goto("/book/query");
    await expect(page.getByRole("heading").first()).toBeVisible();
  });

  test("後台登入頁可載入", async ({ page }) => {
    await page.goto("/admin/login");
    await expect(page.locator("input[type='password']")).toBeVisible();
  });
});

test.describe("後台（需已登入）", () => {
  test.skip(!process.env.E2E_ADMIN_PASSWORD, "需設定 E2E_ADMIN_PASSWORD");

  async function loginAdmin(page: import("@playwright/test").Page) {
    await page.goto("/admin/login");
    await page.locator("input[type='password']").fill(process.env.E2E_ADMIN_PASSWORD!);
    await Promise.all([
      page.waitForURL((url) => url.pathname === "/admin" || url.pathname.startsWith("/admin/")),
      page.getByRole("button", { name: /登入/ }).click(),
    ]);
    // Ensure we left the login screen (cookie set) before navigating further.
    await expect(page).not.toHaveURL(/\/admin\/login$/);
  }

  test("付款審核頁在登入後可開啟", async ({ page }) => {
    await loginAdmin(page);
    await page.goto("/admin/payments");
    await expect(page.getByRole("heading", { name: "付款審核" })).toBeVisible();
  });

  test("經營總覽與系統狀態在登入後可開啟", async ({ page }) => {
    await loginAdmin(page);
    await page.goto("/admin/executive");
    await expect(page.getByRole("heading", { name: "經營總覽" })).toBeVisible();
    await page.goto("/admin/system");
    await expect(page.getByRole("heading", { name: /系統狀態/ })).toBeVisible();
  });
});
