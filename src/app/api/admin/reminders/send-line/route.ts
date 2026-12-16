import { requirePermissionUnlessCron } from "@/lib/admin-api-auth";
import { NextRequest, NextResponse } from "next/server";
import { runCronJob } from "@/lib/job-runs";
import { authorizeCronGet } from "@/lib/cron-request-auth";
import { runSendLineReminder } from "@/lib/send-line-reminder";
import { resolveReminderTriggerSource } from "@/lib/reminder-trigger-source";
import { runBootstrapMigrations } from "@/lib/bootstrap-migrations";

export async function GET(request: NextRequest) {
  const cronAuth = authorizeCronGet(request);
  if (!cronAuth.ok) return cronAuth.response;
  const trigger_source = resolveReminderTriggerSource(request, "GET");
  await runBootstrapMigrations();
  return runCronJob(
    "send-line",
    () =>
      runSendLineReminder({
        force: false,
        // Empty/already-notified heartbeats consume group recipients' LINE quota.
        // Keep actual reservation reminders and failure reporting; an empty run
        // is visible via job_runs and the reminder verification endpoint.
        sendHeartbeatOnEmpty: false,
        enforceDayIdempotency: true,
        trigger_source,
      }),
    { trigger_source }
  );
}

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null);
  const branchId = typeof body?.branch_id === "string" ? body.branch_id.trim() : "";
  if (!branchId) {
    return NextResponse.json({ error: "請重新整理並選擇分店後再發送。" }, { status: 400 });
  }
  const denied = await requirePermissionUnlessCron(request, "reservations:message_send", branchId);
  if (denied) return denied;
  const trigger_source = resolveReminderTriggerSource(request, "POST");
  await runBootstrapMigrations();
  // A store run must never satisfy the all-store daily lock or schedule verification.
  // The operator receives the outcome directly. Do not notify a global group on manual errors.
  return runCronJob(
    "send-line-manual",
    () =>
      runSendLineReminder({
        branchId,
        force: false,
        sendHeartbeatOnEmpty: false,
        enforceDayIdempotency: false,
        trigger_source,
      }),
    { trigger_source, notifyFailure: false }
  );
}
