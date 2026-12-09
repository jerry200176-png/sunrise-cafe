/**
 * Read-only diagnostics for tomorrow LINE reminder cron (send-line).
 */
import { createClient } from "@supabase/supabase-js";
import { isJobRunsTableReady, taipeiDayUtcBounds } from "@/lib/job-runs";
import { isLineConfigured } from "@/lib/line-notify";
import { isAdminConfigured } from "@/lib/supabase-admin";

export type ReminderCronVerify = {
  checked_at: string;
  line_configured: boolean;
  job_runs_ready: boolean;
  last_send_line: {
    status: string | null;
    started_at: string | null;
    finished_at: string | null;
    items_processed: number | null;
    error_message: string | null;
    sent: number | null;
    message: string | null;
    trigger_source: string | null;
    result: string | null;
    duration_ms: number | null;
    reservation_count: number | null;
    skipped_count: number | null;
    guest_sent_count: number | null;
    heartbeat: string | null;
    duplicate: boolean | null;
  } | null;
  today_primary_send_line: {
    started_at: string;
    finished_at: string;
    status: string;
    result: string | null;
    guest_sent_count: number | null;
  } | null;
  branches: { name: string; has_line_group_id: boolean; line_group_id_prefix: string | null }[];
  multi_branch_mode: boolean;
  tomorrow: {
    date: string;
    total_active: number;
    pending_notify: number;
    already_notified: number;
  };
  diagnosis: string[];
};

function db() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  );
}

function taipeiTomorrowRange(now = new Date()) {
  const nowTW = new Date(now.toLocaleString("en-US", { timeZone: "Asia/Taipei" }));
  const tomorrow = new Date(nowTW);
  tomorrow.setDate(tomorrow.getDate() + 1);
  const y = tomorrow.getFullYear();
  const m = String(tomorrow.getMonth() + 1).padStart(2, "0");
  const d = String(tomorrow.getDate()).padStart(2, "0");
  return {
    date: `${y}-${m}-${d}`,
    start: `${y}-${m}-${d}T00:00:00+08:00`,
    end: `${y}-${m}-${d}T23:59:59.999+08:00`,
  };
}

export async function verifyReminderCron(now = new Date()): Promise<ReminderCronVerify> {
  const diagnosis: string[] = [];
  const range = taipeiTomorrowRange(now);

  if (!isAdminConfigured()) {
    return {
      checked_at: now.toISOString(),
      line_configured: isLineConfigured(),
      job_runs_ready: false,
      last_send_line: null,
      today_primary_send_line: null,
      branches: [],
      multi_branch_mode: false,
      tomorrow: { date: range.date, total_active: 0, pending_notify: 0, already_notified: 0 },
      diagnosis: ["SUPABASE_SERVICE_ROLE_KEY 未設定，無法查詢訂位與 cron 紀錄"],
    };
  }

  const jobRunsReady = await isJobRunsTableReady();
  let lastSendLine: ReminderCronVerify["last_send_line"] = null;
  let todayPrimarySendLine: ReminderCronVerify["today_primary_send_line"] = null;

  if (jobRunsReady) {
    const client = db();
    const { startIso } = taipeiDayUtcBounds(now);
    const [{ data }, primary] = await Promise.all([
      client.from("job_runs")
        .select("status, started_at, finished_at, items_processed, error_message, metadata")
        .eq("job_name", "send-line")
        .order("started_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
      client.from("job_runs")
        .select("started_at, finished_at, status, result:metadata->>result, guest_sent_count:metadata->guest_sent_count")
        .eq("job_name", "send-line")
        .eq("metadata->>trigger_source", "cron")
        .gte("started_at", startIso)
        .lte("started_at", now.toISOString())
        .in("status", ["completed", "failed"])
        .not("finished_at", "is", null)
        .filter("metadata->>duplicate", "isdistinct", "true")
        .filter("metadata->>result", "isdistinct", "duplicate_skip")
        .filter("metadata->>result", "isdistinct", "schedule_window_skip")
        .order("started_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
    ]);

    if (primary.error) {
      diagnosis.push("無法查詢今日主要 LINE 排程的執行紀錄");
    } else if (primary.data) {
      const { guest_sent_count, ...run } = primary.data;
      todayPrimarySendLine = {
        ...run,
        guest_sent_count: typeof guest_sent_count === "number" ? guest_sent_count : null,
      };
    }

    if (data) {
      const meta = (data.metadata ?? {}) as Record<string, unknown>;
      lastSendLine = {
        status: data.status as string,
        started_at: data.started_at as string,
        finished_at: (data.finished_at as string | null) ?? null,
        items_processed: (data.items_processed as number) ?? null,
        error_message: (data.error_message as string | null) ?? null,
        sent:
          typeof meta.sent_count === "number"
            ? meta.sent_count
            : typeof meta.sent === "number"
              ? meta.sent
              : null,
        message: typeof meta.message === "string" ? meta.message : null,
        trigger_source: typeof meta.trigger_source === "string" ? meta.trigger_source : null,
        result: typeof meta.result === "string" ? meta.result : null,
        duration_ms:
          typeof meta.duration_ms === "number"
            ? meta.duration_ms
            : typeof meta.wall_duration_ms === "number"
              ? meta.wall_duration_ms
              : null,
        reservation_count:
          typeof meta.reservation_count === "number" ? meta.reservation_count : null,
        skipped_count: typeof meta.skipped_count === "number" ? meta.skipped_count : null,
        guest_sent_count:
          typeof meta.guest_sent_count === "number" ? meta.guest_sent_count : null,
        heartbeat: typeof meta.heartbeat === "string" ? meta.heartbeat : null,
        duplicate: typeof meta.duplicate === "boolean" ? meta.duplicate : null,
      };
    } else {
      diagnosis.push("job_runs 表存在但尚無 send-line 紀錄（Cron 可能從未成功執行）");
    }
  } else {
    diagnosis.push("job_runs 表未建立 — 無法查 Cron 歷史（執行 migration-job-runs.sql）");
  }

  const { data: branchRows } = await db()
    .from("branches")
    .select("name, line_group_id")
    .order("name");

  const branches =
    branchRows?.map((b) => ({
      name: b.name as string,
      has_line_group_id: Boolean(b.line_group_id),
      line_group_id_prefix: b.line_group_id
        ? String(b.line_group_id).slice(0, 6) + "…"
        : null,
    })) ?? [];

  const multiBranch = branches.some((b) => b.has_line_group_id);
  if (multiBranch) {
    const without = branches.filter((b) => !b.has_line_group_id).map((b) => b.name);
    if (without.length) {
      diagnosis.push(`多分店模式：${without.join("、")} 未設 line_group_id，該店訂位會 fallback LINE_GROUP_ID`);
    }
  } else {
    diagnosis.push("Legacy 模式（無 line_group_id）— 使用環境變數 LINE_GROUP_ID 推群組");
  }

  const { data: tomorrowRows } = await db()
    .from("reservations")
    .select("id, is_notified")
    .gte("start_time", range.start)
    .lte("start_time", range.end)
    .neq("status", "cancelled");

  const total = tomorrowRows?.length ?? 0;
  const pending = tomorrowRows?.filter((r) => !r.is_notified).length ?? 0;
  const notified = total - pending;

  if (total === 0) {
    diagnosis.push(`${range.date} 無有效訂位 — 排程不發空檔訊息；可在此查看執行紀錄`);
  } else if (pending === 0) {
    diagnosis.push(
      `${range.date} 有 ${total} 筆訂位但全部 is_notified=true — 排程不重送提醒或狀態訊息`
    );
  } else {
    diagnosis.push(`${range.date} 有 ${pending} 筆待通知 — 下次 Cron 應推播`);
  }

  // Hobby: UTC 12:00 cron may fire anytime 20:00–20:59 Taipei
  diagnosis.push(
    "Vercel Hobby：排程 20:00 可能延遲至 20:59 才觸發；請以 job_runs 確認執行狀態，無待通知訂位時不會發送群組訊息"
  );

  if (lastSendLine?.status === "failed") {
    diagnosis.push(`上次 send-line 失敗：${lastSendLine.error_message ?? "unknown"}`);
  } else if (lastSendLine?.status === "completed" && lastSendLine.sent === 0 && pending > 0
    && lastSendLine.duplicate !== true
    && lastSendLine.result !== "duplicate_skip"
    && lastSendLine.result !== "schedule_window_skip") {
    diagnosis.push("上次 Cron 完成但 sent=0，仍有待通知訂位 — 檢查 line_group_id 或 branch 配對");
  }

  if (!isLineConfigured() && !multiBranch) {
    diagnosis.push("LINE_CHANNEL_ACCESS_TOKEN 或 LINE_GROUP_ID 未設定 — 群組推播無法運作");
  }

  return {
    checked_at: now.toISOString(),
    line_configured: isLineConfigured(),
    job_runs_ready: jobRunsReady,
    last_send_line: lastSendLine,
    today_primary_send_line: todayPrimarySendLine,
    branches,
    multi_branch_mode: multiBranch,
    tomorrow: {
      date: range.date,
      total_active: total,
      pending_notify: pending,
      already_notified: notified,
    },
    diagnosis,
  };
}
