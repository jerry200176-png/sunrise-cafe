import { createHash } from "node:crypto";
import { test, expect, type Page } from "@playwright/test";
import { seedAdminSession } from "./helpers/admin-session";

const reservation = {
  id: "r-message-1",
  booking_code: "MSG001",
  room_id: "room-1",
  customer_name: "未綁 LINE 客人",
  phone: "0912345678",
  email: null,
  start_time: "2026-08-20T04:00:00.000Z",
  end_time: "2026-08-20T06:00:00.000Z",
  status: "pending",
  total_price: 2000,
  guest_count: 4,
  notes: null,
  is_notified: false,
  is_deposit_paid: false,
  line_user_id: null,
  created_at: "2026-08-13T02:00:00.000Z",
  room_with_branch: { id: "room-1", name: "包廂 A", branch: { name: "大安店" } },
};

const reservation2 = {
  ...reservation,
  id: "r-message-2",
  booking_code: "MSG002",
  start_time: "2026-08-21T04:00:00.000Z",
  end_time: "2026-08-21T06:00:00.000Z",
};

const reservationDifferentContact = {
  ...reservation2,
  id: "r-message-3",
  booking_code: "MSG003",
  phone: "0987654321",
};

async function mockReservationApis(
  page: Page,
  actions: Array<Record<string, unknown>>,
  reservations: Array<Record<string, unknown>> = [reservation],
  options: { copyResponse?: "mismatch" | "missing"; paths?: string[] } = {}
) {
  const batchId = "11111111-1111-4111-8111-111111111111";
  const digest = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");
  await page.route("**/api/branches**", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify([
        {
          id: "branch-1",
          name: "大安店",
          display_name: "昇昇咖啡（大安店）",
          payment_info: "銀行：測試銀行 123",
          line_pay_url: "https://pay.example/msg",
        },
      ]),
    });
  });
  await page.route("**/api/settings**", async (route) => {
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ current_branch_id: "branch-1" }) });
  });
  await page.route("**/api/rooms**", async (route) => {
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify([{ id: "room-1", name: "包廂 A", branch_id: "branch-1", capacity: 8 }]) });
  });
  await page.route("**/api/reservations**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith("/message-actions/batch") || url.pathname.endsWith("/message-actions/batch/v2")) {
      const isV2 = url.pathname.endsWith("/v2");
      const body = JSON.parse(route.request().postData() ?? "{}");
      const selected = reservations.filter((item) => body.reservation_ids.includes(item.id));
      const blocked = new Set(selected.map((item) => item.phone)).size > 1;
      const combined = selected.map((item, index) => `===== 第 ${index + 1} 筆訂位 =====\ncanonical ${item.booking_code}`).join("\n\n");
      if (isV2) {
        options.paths?.push(url.pathname);
        expect(route.request().method()).toBe("POST");
        expect(body).toMatchObject({ version: 2, action: "copied", template_key: "deposit_request", batch_id: batchId });
        expect(["single", "all"]).toContain(body.mode);
        expect(body.reservation_ids).toEqual(selected.map((item) => item.id));
        expect(body.digests).toEqual(selected.map((item) => ({ id: item.id, digest: digest(`canonical ${item.booking_code}`) })));
        if (body.mode === "all") expect(body.combined_digest).toBe(digest(combined));
        else { expect(selected).toHaveLength(1); expect(body.combined_digest).toBeUndefined(); }
        actions.push(body);
      } else expect(body.action).toBe("preview");
      await route.fulfill({
        status: body.action === "copied" && blocked ? 409 : 200,
        contentType: "application/json",
        body: JSON.stringify({
          ok: !blocked,
          batch_id: batchId,
          ...(isV2 ? { version: 2 } : {}),
          can_batch_copy: !blocked,
          warnings: blocked ? ["選取的訂位不是同一位客人／聯絡資料，無法複製全部。"] : [],
          items: selected.map((item) => ({
            reservation_id: item.id,
            customer_name: item.customer_name,
            date_label: item.start_time === reservation.start_time ? "2026/08/20 (週四)" : "2026/08/21 (週五)",
            start_time: item.start_time,
            end_time: item.end_time,
            booking_code: item.booking_code,
            deposit_amount: 1000,
            text: `canonical ${item.booking_code}`,
          })),
          combined_text: combined,
          action_ids: selected.map((_, index) => `batch-a-${index + 1}`),
        }),
      });
      return;
    }
    if (url.pathname.endsWith("/message-actions/v2")) {
      options.paths?.push(url.pathname);
      const body = JSON.parse(route.request().postData() ?? "{}");
      expect(route.request().method()).toBe("POST");
      expect(body).toMatchObject({ version: 2, channel: "manual_line", template_key: "booking_confirmation", digest: digest("canonical message") });
      expect(["copied", "manual_sent"]).toContain(body.action);
      actions.push(body);
      if (options.copyResponse) {
        await route.fulfill({ status: options.copyResponse === "missing" ? 404 : 409, contentType: "application/json", body: JSON.stringify({ error: "synthetic failure" }) });
        return;
      }
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, version: 2, action: body.action, action_id: `a-${actions.length}`, text: "canonical message" }) });
      return;
    }
    if (url.pathname.endsWith("/message-actions")) {
      if (route.request().method() === "POST") {
        options.paths?.push(url.pathname);
        await route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "unexpected legacy write" }) });
        return;
      }
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, template_key: "booking_confirmation", text: "canonical message" }) });
      return;
    }
    // GET /api/reservations 回傳 { items, nextCursor, total, warnings }；這些訂位都是未結案（scope=active）
    const items = url.searchParams.get("scope") === "active" ? reservations : [];
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ items, nextCursor: null, total: items.length, warnings: [] }),
    });
  });
}

test("未綁 LINE 客人可複製訊息並留下人工傳送紀錄", async ({ page, context }) => {
  await seedAdminSession(context);
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const actions: Array<Record<string, unknown>> = [];
  const paths: string[] = [];
  await mockReservationApis(page, actions, [reservation], { paths });

  await page.goto("/admin");
  await page.getByRole("button", { name: "訊息工作台" }).click();
  await expect(page.getByRole("heading", { name: "訊息工作台" })).toBeVisible();
  await expect(page.getByText("尚未綁定官方 LINE")).toBeVisible();
  await expect(page.locator("#reservation-message-preview")).toHaveValue("canonical message");

  await page.getByRole("button", { name: "產生並複製" }).click();
  const markSent = page.getByRole("button", { name: "標記已傳送" });
  await expect(markSent).toBeEnabled();
  await markSent.click();
  await expect(page.getByText("已記錄人工傳送")).toBeVisible();
  expect(actions.map((action) => action.action)).toEqual(["copied", "manual_sent"]);
  expect(paths).toEqual(["/api/reservations/r-message-1/message-actions/v2", "/api/reservations/r-message-1/message-actions/v2"]);
});

for (const copyResponse of ["mismatch", "missing"] as const) {
  test(`v2 ${copyResponse} 回應不回退舊寫入或標記傳送`, async ({ page, context }) => {
    await seedAdminSession(context);
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    const actions: Array<Record<string, unknown>> = [];
    const paths: string[] = [];
    await mockReservationApis(page, actions, [reservation], { copyResponse, paths });
    await page.goto("/admin");
    await page.getByRole("button", { name: "訊息工作台" }).click();
    await expect(page.locator("#reservation-message-preview")).toHaveValue("canonical message");
    await page.getByRole("button", { name: "產生並複製" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "操作紀錄結果未確認" })).toBeVisible();
    await expect(page.getByRole("button", { name: "標記已傳送" })).toBeDisabled();
    expect(paths).toEqual(["/api/reservations/r-message-1/message-actions/v2"]);
    expect(actions).toHaveLength(1);
  });
}

test("同一客人的多天訂位可預覽、複製全部與逐筆複製", async ({ page, context }) => {
  await seedAdminSession(context);
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const actions: Array<Record<string, unknown>> = [];
  const paths: string[] = [];
  await mockReservationApis(page, actions, [reservation, reservation2], { paths });

  await page.goto("/admin");
  await page.getByRole("checkbox", { name: /未綁 LINE 客人 MSG001/ }).check();
  await page.getByRole("checkbox", { name: /未綁 LINE 客人 MSG002/ }).check();
  await page.getByRole("button", { name: "批次複製訂金訊息" }).click();

  await expect(page.getByRole("heading", { name: "批次複製訂金訊息" })).toBeVisible();
  await expect(page.getByText("訂位碼：MSG001")).toBeVisible();
  await expect(page.getByText("訂位碼：MSG002")).toBeVisible();
  await page.getByRole("button", { name: "複製全部" }).click();
  await expect(page.getByText(/已複製全部訊息/)).toBeVisible();
  expect(actions.at(-1)).toMatchObject({ action: "copied", reservation_ids: ["r-message-1", "r-message-2"] });

  await page.getByRole("button", { name: "單獨複製" }).first().click();
  await expect(page.getByText(/已複製；已複製不等於已傳送/)).toBeVisible();
  expect(paths).toEqual(["/api/reservations/message-actions/batch/v2", "/api/reservations/message-actions/batch/v2"]);
});

test("不同聯絡資料只顯示警告並阻止複製全部", async ({ page, context }) => {
  await seedAdminSession(context);
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const actions: Array<Record<string, unknown>> = [];
  await mockReservationApis(page, actions, [reservation, reservationDifferentContact]);

  await page.goto("/admin");
  await page.getByRole("checkbox", { name: /未綁 LINE 客人 MSG001/ }).check();
  await page.getByRole("checkbox", { name: /未綁 LINE 客人 MSG003/ }).check();
  await page.getByRole("button", { name: "批次複製訂金訊息" }).click();

  await expect(page.getByRole("alert").filter({ hasText: "不能複製全部" })).toBeVisible();
  await expect(page.getByRole("button", { name: "複製全部" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "單獨複製" }).first()).toBeEnabled();
  expect(actions).toHaveLength(0);
});

test("手機搜尋同名訂位時保留各自的審核及到店操作", async ({ page, context }) => {
  await page.setViewportSize({ width: 320, height: 650 });
  await seedAdminSession(context, { role: "staff", branch_ids: ["branch-1"], legacy: false });
  const actions: Array<Record<string, unknown>> = [];
  const name = "測試客人";
  await mockReservationApis(page, actions, [
    { ...reservation, customer_name: name },
    { ...reservation2, customer_name: name, status: "confirmed", is_deposit_paid: true },
  ]);
  await page.goto("/admin");
  const search = page.getByRole("textbox", { name: "搜尋訂位" });
  await search.fill(name);
  const pending = page.getByRole("listitem").filter({ has: page.getByRole("checkbox", { name: /MSG001/ }) });
  const confirmed = page.getByRole("listitem").filter({ has: page.getByRole("checkbox", { name: /MSG002/ }) });
  await expect(pending.getByRole("button", { name: /拒絕/ })).toBeVisible();
  await expect(confirmed.getByRole("button", { name: /拒絕/ })).toHaveCount(0);
  await expect(confirmed.getByRole("button", { name: /已到店/ })).toBeVisible();
  const customer = confirmed.getByText(name, { exact: true });
  await expect(customer).toBeVisible();
  expect(await customer.evaluate((element) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    return range.getClientRects().length;
  })).toBe(1);
  for (const control of [search, page.getByRole("button", { name: "即將到來" }), confirmed.getByRole("button", { name: "編輯訂位" })]) {
    expect((await control.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await search.press("Escape");
  await expect(confirmed).toHaveCount(0);
  await expect(search).toBeFocused();
  expect(actions).toEqual([]);
});

test("部分選取與隱藏項目在鍵盤操作和篩選後保持清楚", async ({ page, context }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await seedAdminSession(context);
  const actions: Array<Record<string, unknown>> = [];
  await mockReservationApis(page, actions, [reservation, reservation2]);
  await page.goto("/admin");
  const first = page.getByRole("checkbox", { name: /未綁 LINE 客人 MSG001/ });
  await first.focus();
  await page.keyboard.press("Space");
  const all = page.getByRole("checkbox", { name: "選取目前列表訂位" });
  await expect(all).toHaveJSProperty("indeterminate", true);
  await expect(page.getByText("目前清單 1 筆", { exact: true })).toBeVisible();
  await page.getByRole("textbox", { name: "搜尋訂位" }).fill("MSG002");
  await expect(page.getByText(/目前清單 0 筆，清單外 1 筆/)).toBeVisible();
  await all.focus();
  await page.keyboard.press("Space");
  await expect(page.getByText(/目前清單 1 筆，清單外 1 筆/)).toBeVisible();
  await page.keyboard.press("Space");
  await page.getByRole("button", { name: "批次複製訂金訊息" }).click();
  await expect(page.getByRole("heading", { name: "批次複製訂金訊息" })).toBeVisible();
  await expect(page.getByText("訂位碼：MSG001")).toBeVisible();
  await expect(page.getByText("訂位碼：MSG002")).toHaveCount(0);
  expect(actions).toHaveLength(0);
});
