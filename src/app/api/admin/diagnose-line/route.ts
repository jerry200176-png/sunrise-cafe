import { NextRequest, NextResponse } from "next/server";
import { requirePermissionUnlessCron } from "@/lib/admin-api-auth";
import { createClient } from "@supabase/supabase-js";
import { fetchCustomerLineQuotaAudits, fetchLineQuotaAudit } from "@/lib/line-usage";
import { observeLineProviderRejection } from "@/lib/line-provider-observability";

function supabaseAdmin() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  );
}

// 用法：/api/admin/diagnose-line?code=訂位代號
export async function GET(request: NextRequest) {
  const denied = await requirePermissionUnlessCron(request, "line:audit");
  if (denied) return denied;
  const code = request.nextUrl.searchParams.get("code");
  if (!code) {
    return NextResponse.json({ error: "請帶 ?code=訂位代號" }, { status: 400 });
  }
  // 預設只做唯讀診斷，不主動發測試訊息給客人；需明確帶 ?send=1 才推播
  const allowSend = request.nextUrl.searchParams.get("send") === "1";

  const { data: r } = await supabaseAdmin()
    .from("reservations")
    .select("id, status, line_user_id, total_price, customer_name, phone")
    .eq("booking_code", code.toUpperCase())
    .single();

  if (!r) {
    return NextResponse.json({ error: "找不到訂位" }, { status: 404 });
  }

  const customerToken = process.env.LINE_CUSTOMER_ACCESS_TOKEN;
  let lineTest: { ok: boolean; status: number; body: string } | null = null;

  if (allowSend && r.line_user_id && customerToken) {
    const res = await fetch("https://api.line.me/v2/bot/message/push", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${customerToken}`,
      },
      body: JSON.stringify({
        to: r.line_user_id,
        messages: [{ type: "text", text: "🔧 LINE 連線測試（系統自動發送，請忽略）" }],
      }),
    });
    lineTest = { ok: res.ok, status: res.status, body: await res.text() };
    if (!res.ok) {
      observeLineProviderRejection({ channel: "customer", operation: "push", status: res.status });
    }
  }

  // 測試群組通知 token（LINE_CHANNEL_ACCESS_TOKEN）
  const groupToken = process.env.LINE_CHANNEL_ACCESS_TOKEN;
  const groupId = process.env.LINE_GROUP_ID;
  let groupTest: { ok: boolean; status: number; body: string } | null = null;
  let groupBotInfo: {
    name?: string;
    basicId?: string;
    error?: string;
    usage?: {
      status: "complete" | "partial" | "unavailable";
      monthUsed: number | null;
      monthLimit: number | null;
      planType: "none" | "limited" | null;
      todayPush: number | null;
      fetchedAt: string;
      endpoints: {
        consumption: "available" | "unavailable";
        quota: "available" | "unavailable";
        dailyPush: "available" | "unavailable";
      };
    };
  } = {};

  if (groupToken) {
    // 查這個 token 屬於哪個帳號
    const infoRes = await fetch("https://api.line.me/v2/bot/info", {
      headers: { Authorization: `Bearer ${groupToken}` },
    });
    if (infoRes.ok) {
      const info = await infoRes.json() as { displayName?: string; basicId?: string };
      groupBotInfo = { name: info.displayName, basicId: info.basicId };
    } else {
      groupBotInfo = { error: `token 無效 (${infoRes.status})` };
    }

    // Read-only monthly quota plus today's Messaging API push count.
    const quotaAudit = await fetchLineQuotaAudit(groupToken);
    groupBotInfo = {
      ...groupBotInfo,
      usage: {
        status: quotaAudit.status,
        monthUsed: quotaAudit.snapshot.used,
        monthLimit: quotaAudit.snapshot.limit,
        planType: quotaAudit.snapshot.limitType,
        todayPush: quotaAudit.snapshot.dailyPush,
        fetchedAt: quotaAudit.fetchedAt,
        endpoints: {
          consumption: quotaAudit.endpoints.consumption.available ? "available" : "unavailable",
          quota: quotaAudit.endpoints.quota.available ? "available" : "unavailable",
          dailyPush: quotaAudit.endpoints.dailyPush.available ? "available" : "unavailable",
        },
      },
    };
  }

  // Customer official accounts (default + per-branch) have their own monthly quota.
  const customerBotUsage = (await fetchCustomerLineQuotaAudits()).map((a) => ({
    label: a.label,
    kind: a.kind,
    branchId: a.branchId,
    status: a.audit.status,
    level: a.level,
    percentUsed: a.percentUsed,
    monthUsed: a.audit.snapshot.used,
    monthLimit: a.audit.snapshot.limit,
    planType: a.audit.snapshot.limitType,
    todayPush: a.audit.snapshot.dailyPush,
    fetchedAt: a.audit.fetchedAt,
  }));

  if (allowSend && groupToken && groupId) {
    const res = await fetch("https://api.line.me/v2/bot/message/push", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${groupToken}`,
      },
      body: JSON.stringify({
        to: groupId,
        messages: [{ type: "text", text: "🔧 群組通知測試（系統自動發送，請忽略）" }],
      }),
    });
    groupTest = { ok: res.ok, status: res.status, body: await res.text() };
    if (!res.ok) {
      observeLineProviderRejection({ channel: "group", operation: "push", status: res.status });
    }
  } else if (!groupToken || !groupId) {
    groupTest = { ok: false, status: 0, body: "缺少 LINE_CHANNEL_ACCESS_TOKEN 或 LINE_GROUP_ID" };
  } else {
    groupTest = { ok: false, status: 0, body: "唯讀診斷未發送（如需測試請帶 ?send=1）" };
  }

  return NextResponse.json({
    booking: {
      id: r.id,
      customer: r.customer_name,
      phone: r.phone,
      status: r.status,
      total_price: r.total_price,
      has_line_id: !!r.line_user_id,
    },
    diagnosis: {
      canSendLine: !!r.line_user_id && r.total_price != null,
      reason: !r.line_user_id
        ? "❌ 客人尚未綁定 LINE"
        : r.total_price == null
          ? "❌ 尚未填入總金額"
          : "✅ 條件齊全，可以發送",
    },
    lineTest,
    groupBotInfo,
    customerBotUsage,
    groupTest,
  });
}
