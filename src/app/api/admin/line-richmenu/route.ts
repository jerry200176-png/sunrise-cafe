import { NextRequest, NextResponse } from "next/server";
import { requirePermission } from "@/lib/admin-api-auth";
import { branchCustomerBots } from "@/lib/customer-line-bots";
import { publishRichMenu, removeRichMenu } from "@/lib/line-richmenu";
import { daanMenu } from "@/lib/line-richmenu-rollout";

const USER_ID = /^U[0-9a-f]{32}$/;
/** Includes read-back checks before the new default becomes visible. */
export const maxDuration = 30;

/**
 * 發布／移除 LINE 底部選單。只有店主（line:audit）可用。
 * body: { action: "publish" | "remove", userId?: 只給這位 LINE 使用者（試用）, branchId?: 分店自己的客人帳號 }
 */
export async function POST(request: NextRequest) {
  // Owner-only, same permission as the LINE account audit: this changes what every guest sees.
  const denied = await requirePermission(request, "line:audit");
  if (denied) return denied;

  const body = (await request.json().catch(() => null)) as {
    action?: string; userId?: string; branchId?: string; expectedVersion?: string;
  } | null;
  const action = body?.action;
  if (action === "inspect-daan" || action === "publish-daan" || action === "restore-daan") {
    if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json" ||
        body?.branchId !== undefined || body?.userId !== undefined ||
        (action !== "inspect-daan" && (typeof body?.expectedVersion !== "string" || !/^[a-f0-9]{64}$/.test(body.expectedVersion)))) {
      return NextResponse.json({ error: "請先檢查大安店預設選單與版本" }, { status: 400 });
    }
    const customer = process.env.LINE_CUSTOMER_ACCESS_TOKEN?.trim();
    if (!customer) return NextResponse.json({ error: "未設定大安店帳號" }, { status: 400 });
    try {
      const result = await daanMenu(customer, action, body?.expectedVersion);
      console.info("[line-richmenu]", action, result.changed);
      return NextResponse.json({ ok: true, ...result }, { headers: { "Cache-Control": "no-store" } });
    } catch {
      // An uncertain response after switching requires a read, never a blind retry or removal.
      return NextResponse.json({ ok: false, error: "無法確認選單狀態，請重新檢查目前版本" }, { status: 502 });
    }
  }
  if (action !== "publish" && action !== "remove") return NextResponse.json({ error: "action 必須是 publish 或 remove" }, { status: 400 });
  if (body?.userId !== undefined && !USER_ID.test(body.userId)) return NextResponse.json({ error: "userId 格式不正確" }, { status: 400 });

  // A named branch must have its own account; never fall back to another store's guests.
  const token = body?.branchId
    ? branchCustomerBots().find((b) => b.branchId === body.branchId)?.token
    : process.env.LINE_CUSTOMER_ACCESS_TOKEN;
  if (!token) return NextResponse.json({ error: "找不到這個客人帳號的 token" }, { status: 400 });

  try {
    const richMenuId = action === "publish" ? await publishRichMenu(token, body?.userId) : (await removeRichMenu(token, body?.userId), null);
    console.info("[line-richmenu]", action, body?.userId ? "user" : "all", body?.branchId ?? "default");
    return NextResponse.json({ ok: true, action, scope: body?.userId ? "user" : "all", richMenuId });
  } catch (err) {
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : "failed" }, { status: 502 });
  }
}
