import { NextRequest, NextResponse } from "next/server";
import {
  isAdminConfigured,
  fetchBranch,
  getBlockedSlots,
} from "@/lib/supabase-admin";
import { hasValidAdminSession } from "@/lib/admin-api-auth";
import { getRateLimitMode } from "@/lib/rate-limit";
import { isStripeEnabled } from "@/lib/stripe";
import { isLookupSigningConfigured } from "@/lib/lookup-token";

/**
 * 訂位後端健康檢查：確認 Vercel 上 SUPABASE_SERVICE_ROLE_KEY 與 get_blocked_slots 是否正常。
 * 公開請求僅回傳 ok 狀態；詳細診斷需後台登入。
 */
export async function GET(request: NextRequest) {
  const isAdmin = await hasValidAdminSession(request);
  const serviceRoleOk = isAdminConfigured();

  if (!serviceRoleOk) {
    if (!isAdmin) {
      return NextResponse.json({ ok: false }, { status: 503 });
    }
    return NextResponse.json(
      {
        ok: false,
        message: "訂位功能無法使用：未設定 SUPABASE_SERVICE_ROLE_KEY",
        serviceRoleConfigured: false,
        hint: "請在 Vercel 專案 → Settings → Environment Variables 新增 SUPABASE_SERVICE_ROLE_KEY",
      },
      { status: 503 }
    );
  }

  try {
    const branchesRes = await fetch(
      `${process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, "")}/rest/v1/branches?select=id&archived_at=is.null&limit=1`,
      {
        method: "GET",
        headers: {
          apikey: process.env.SUPABASE_SERVICE_ROLE_KEY!,
          Authorization: `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}`,
          "Content-Type": "application/json",
        },
        cache: "no-store",
      }
    );
    if (!branchesRes.ok) {
      if (!isAdmin) {
        return NextResponse.json({ ok: false }, { status: 503 });
      }
      return NextResponse.json(
        {
          ok: false,
          message: "無法讀取分店資料",
          serviceRoleConfigured: true,
          status: branchesRes.status,
          body: (await branchesRes.text()).slice(0, 300),
        },
        { status: 503 }
      );
    }
    const branches = (await branchesRes.json()) as { id: string }[];
    const branchId = Array.isArray(branches) && typeof branches[0]?.id === "string" ? branches[0].id : null;
    if (!branchId) throw new Error("no active branch available");
    const today = new Date().toISOString().slice(0, 10);
    // Independent once branchId is known: run both in parallel (saves one DB round trip).
    const [branch, slots] = await Promise.all([fetchBranch(branchId), getBlockedSlots(branchId, today)]);
    if (!branch || branch.id !== branchId || branch.archived_at !== null) {
      throw new Error("active branch unavailable");
    }
    if (!Array.isArray(slots)) throw new Error("booking availability unavailable");
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (!isAdmin) {
      return NextResponse.json({ ok: false }, { status: 503 });
    }
    return NextResponse.json(
      {
        ok: false,
        message: "後端連線或 RPC 錯誤",
        serviceRoleConfigured: true,
        error: message,
        hint:
          message.includes("get_blocked_slots") || message.includes("rpc")
            ? "請在 Supabase SQL Editor 執行 supabase/migration-get-blocked-slots.sql 建立 get_blocked_slots 函式"
            : "請檢查 Vercel 環境變數與 Supabase 專案是否正常",
      },
      { status: 503 }
    );
  }

  const rateLimitMode = getRateLimitMode();
  const signingOk = isLookupSigningConfigured();
  const defenses = {
    rate_limit_mode: rateLimitMode,
    rate_limit_grade:
      rateLimitMode === "upstash"
        ? "distributed"
        : rateLimitMode === "memory"
          ? "degraded_per_isolate"
          : "disabled",
    stripe_enabled: isStripeEnabled(),
    guest_lookup_signing: signingOk ? "configured" : "missing",
  };

  if (!isAdmin) {
    return NextResponse.json({ ok: signingOk, ...defenses }, { status: signingOk ? 200 : 503 });
  }

  return NextResponse.json(
    {
      ok: signingOk,
      message: signingOk
        ? "訂位後端正常（Service Role 與 get_blocked_slots 可用）"
        : "未設定 GUEST_LOOKUP_SECRET 或 SESSION_SECRET：客人查詢／確認連結無法簽章",
      serviceRoleConfigured: true,
      ...defenses,
    },
    { status: signingOk ? 200 : 503 }
  );
}