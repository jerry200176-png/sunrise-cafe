/**
 * Tomorrow LINE reminder core — idempotent, observable, heartbeat on empty/already-notified.
 */
import { NextResponse } from "next/server";
import {
  fetchReservationsForReminder,
  fetchTomorrowsReservations,
  fetchBranches,
  updateReservationAdmin,
  isAdminConfigured,
} from "@/lib/supabase-admin";
import {
  sendLineMessageToGroup,
  sendLineMessage,
  sendLineFlexToGroup,
  sendLineFlex,
  buildReminderDigestFlexChunks,
  isLineConfigured,
  LineInformationalSuppressedError,
} from "@/lib/line-notify";
import { sendLineFlexMessage } from "@/lib/line";
import {
  buildGuestReminderDigestFlexChunks,
  REMINDER_DIGEST_CAROUSEL_MAX,
} from "@/lib/line-cards";
import { errorToDetail } from "@/lib/cron-alert";
import { reservationMatchesBranch, type ReminderReservationShape } from "@/lib/reminder-branch-match";
import { signAttendanceToken } from "@/lib/attendance-token";
import { isLookupSigningConfigured, signLookupToken } from "@/lib/lookup-token";
import { BOOKING_ORIGIN } from "@/lib/public-site";
import { taipeiDateString } from "@/lib/datetime";
import {
  findSuccessfulSendLineRunToday,
  findRecentSendLineHeartbeat,
  type ReminderTriggerSource,
} from "@/lib/job-runs";
import {
  buildReminderRunEvidence,
  classifyReminderFailure,
  mapTriggerToSource,
  type ReminderFailureStage,
} from "@/lib/reminder-run-evidence";
import { reminderScheduleWindow } from "@/lib/reminder-schedule";
import {
  claimLineReminderDelivery,
  markLineReminderDelivery,
  safeLineDeliveryError,
  type LineReminderDeliveryType,
} from "@/lib/line-delivery";

export const CAT_MESSAGES = [
  "喵～沒訂位！Ivy 妳備好零食了嗎？本喵五分鐘後到 🐱",
  "喵！明日空班。御碩你欠我一罐罐頭，記帳了喔 🐾",
  "明天空班。鄭昇老師你的膝蓋今晚已被本喵預約，請勿臨時取消 ฅ(＾・ω・＾ฅ)",
  "喵嗚～沒訂位。Maggie 妳的零食是我的，妳的外套也是我的，其實妳所有東西都是我的 🐱",
  "明日無訂位。本喵將展開全店巡邏，所有椅子都是我的，不要攔我 🐾",
];

export type ReminderHeartbeat = "digest" | "cat" | "already_notified" | "duplicate_skip" | "none";

export type ReminderRunObservability = {
  trigger_source: ReminderTriggerSource;
  started_at: string;
  finished_at: string;
  duration_ms: number;
  reservation_count: number;
  sent_count: number;
  skipped_count: number;
  guest_sent_count: number;
  result:
    | "sent"
    | "already_notified"
    | "no_eligible"
    | "empty_cat"
    | "duplicate_skip"
    | "schedule_window_skip"
    | "error"
    | "partial";
  error: string | null;
  heartbeat: ReminderHeartbeat;
  heartbeat_keys: string[];
  taipei_date: string;
  duplicate: boolean;
  /** Phase 1: LINE acceptance ≠ end-user delivery */
  accepted_count: number;
  rejected_count: number;
  delivery_certainty: "accepted_by_line" | "rejected_by_line" | "delivery_unknown" | "not_attempted";
};

export type BranchRow = { id: string; name: string; line_group_id?: string | null };

export function alreadyNotifiedCronMessage(count: number, now = new Date()): string {
  const when = now.toLocaleString("zh-TW", { timeZone: "Asia/Taipei" });
  return `📅 明日訂位提醒已執行\n共 ${count} 筆訂位，皆已通知過（無需重送）\n時間：${when}`;
}

export function emptyCatMessage(rng = Math.random): string {
  return CAT_MESSAGES[Math.floor(rng() * CAT_MESSAGES.length)]!;
}

function toEnriched(r: Record<string, unknown>) {
  const room = r.room as { name?: string; branch?: { name?: string } } | undefined;
  return {
    booking_code: r.booking_code as string,
    room_name: room?.name ?? "—",
    branch_name: room?.branch?.name ?? "—",
    start_time: r.start_time as string,
    end_time: r.end_time as string,
    customer_name: r.customer_name as string,
    phone: r.phone as string,
    guest_count: r.guest_count as number | null | undefined,
    notes: r.notes as string | null | undefined,
  };
}

function reminderDate(row: Record<string, unknown>): string {
  return taipeiDateString(new Date(String(row.start_time)));
}

type ClaimedRow = { row: Record<string, unknown>; deliveryId: string | null };
type ClaimRowsResult = { toSend: ClaimedRow[]; handledRows: Record<string, unknown>[] };

async function claimRows(
  rows: Record<string, unknown>[],
  reminderType: LineReminderDeliveryType,
  reminderDateValue: string,
  recipientType: "group" | "guest",
  recipientId: string
): Promise<ClaimRowsResult> {
  const toSend: ClaimedRow[] = [];
  const handledRows: Record<string, unknown>[] = [];
  try {
    for (const row of rows) {
      const result = await claimLineReminderDelivery({
        reminderType,
        reminderDate: reminderDateValue,
        reservationId: String(row.id),
        recipientType,
        recipientId,
      });
      // Before the migration is available, preserve the old flag-based behavior.
      // Once the ledger exists, only an explicit claim may send.
      if (!result.available || result.id) toSend.push({ row, deliveryId: result.id });
      else handledRows.push(row);
    }
  } catch (error) {
    if (toSend.length > 0) {
      await settleClaimsBestEffort(toSend, "failed", error);
    }
    throw error;
  }
  return { toSend, handledRows };
}

async function settleClaims(claimed: ClaimedRow[], status: "sent" | "failed", error?: unknown) {
  await Promise.all(
    claimed
      .filter((item) => item.deliveryId)
      .map((item) =>
        markLineReminderDelivery(item.deliveryId!, {
          status,
          error: status === "failed" ? safeLineDeliveryError(error) : null,
        })
      )
  );
}

async function settleClaimsBestEffort(
  claimed: ClaimedRow[],
  status: "sent" | "failed",
  error?: unknown
): Promise<void> {
  try {
    await settleClaims(claimed, status, error);
  } catch (settleError) {
    console.error(`[send-line] 傳送狀態回寫失敗: ${safeLineDeliveryError(settleError)}`);
  }
}

async function pushDigestToGroup(
  rows: Record<string, unknown>[],
  groupId: string | null,
  labelPrefix: string,
  reminderType: "d1_group" = "d1_group"
) {
  const sentRows: Record<string, unknown>[] = [];
  const handledRows: Record<string, unknown>[] = [];
  let messageCount = 0;
  let errorCount = 0;
  let providerRejectedCount = 0;
  let firstError: string | undefined;
  let firstErrorClass: string | undefined;
  const recipientId = groupId ?? "legacy-group";
  const date = reminderDate(rows[0]!);
  for (let offset = 0; offset < rows.length; offset += REMINDER_DIGEST_CAROUSEL_MAX) {
    const rowChunk = rows.slice(offset, offset + REMINDER_DIGEST_CAROUSEL_MAX);
    let claimed: ClaimedRow[] = [];
    let accepted = false;
    let stage: ReminderFailureStage = "pre_send";
    try {
      const claims = await claimRows(rowChunk, reminderType, date, "group", recipientId);
      handledRows.push(...claims.handledRows);
      if (claims.toSend.length === 0) continue;
      claimed = claims.toSend;
      handledRows.push(...claimed.map((item) => item.row));
      const enriched = claimed.map((item) => toEnriched(item.row));
      const part = rows.length > REMINDER_DIGEST_CAROUSEL_MAX
        ? `（${Math.floor(offset / REMINDER_DIGEST_CAROUSEL_MAX) + 1}/${Math.ceil(rows.length / REMINDER_DIGEST_CAROUSEL_MAX)}）`
        : "";
      const alt = `${labelPrefix}，共 ${rows.length} 筆${part}`;
      const [chunk] = buildReminderDigestFlexChunks(enriched);
      stage = "provider_send";
      if (groupId) await sendLineFlexToGroup(alt, chunk!, groupId);
      else await sendLineFlex(alt, chunk!);
      accepted = true;
      stage = "post_accept";
      messageCount++;
      await settleClaims(claimed, "sent");
      await Promise.all(
        claimed.map((item) => updateReservationAdmin(String(item.row.id), { is_notified: true }))
      );
      sentRows.push(...claimed.map((item) => item.row));
    } catch (error) {
      errorCount++;
      const classified = classifyReminderFailure("staff", stage, error);
      if (classified.provider_rejected) providerRejectedCount++;
      if (!firstError) {
        firstError = classified.safe_summary;
        firstErrorClass = classified.error_class;
      }
      if (claimed.length > 0) {
        await settleClaimsBestEffort(claimed, accepted ? "sent" : "failed", error);
      }
      console.error(`[send-line] 群組摘要傳送失敗: ${safeLineDeliveryError(error)}`);
    }
  }
  return {
    sent: messageCount,
    errors: errorCount,
    providerRejected: providerRejectedCount,
    firstError,
    firstErrorClass,
    rows: sentRows,
    handled: handledRows,
  };
}

async function sendInformationalMessage(
  text: string,
  heartbeatKey: string,
  now: Date
): Promise<boolean> {
  if (await findRecentSendLineHeartbeat(heartbeatKey, now)) return false;
  try {
    await sendLineMessage(text, { priority: "informational" });
    return true;
  } catch (error) {
    if (error instanceof LineInformationalSuppressedError) {
      console.info(`[send-line] informational heartbeat suppressed: ${error.reason}`);
      return false;
    }
    throw error;
  }
}

async function sendInformationalMessageToGroup(
  text: string,
  groupId: string,
  branchName: string,
  heartbeatKey: string,
  now: Date
) {
  try {
    if (await findRecentSendLineHeartbeat(heartbeatKey, now)) return false;
    await sendLineMessageToGroup(text, groupId, { priority: "informational" });
    return true;
  } catch (error) {
    if (error instanceof LineInformationalSuppressedError) {
      console.info(`[send-line] informational heartbeat suppressed for ${branchName}: ${error.reason}`);
    } else {
      console.error(`[send-line] status msg failed for branch ${branchName}:`, error);
    }
    return false;
  }
}

async function pushTextToGroups(
  text: string,
  activeBranches: BranchRow[],
  useLegacyMode: boolean,
  heartbeatKey: string,
  now: Date
): Promise<number> {
  if (useLegacyMode) {
    return (await sendInformationalMessage(text, heartbeatKey, now)) ? 1 : 0;
  }
  const results = await Promise.all(
    activeBranches.map((branch) =>
      sendInformationalMessageToGroup(
        text,
        branch.line_group_id!,
        branch.name,
        `${branch.line_group_id}:${heartbeatKey}`,
        now
      )
    )
  );
  return results.filter(Boolean).length;
}

export type SendLineReminderOptions = {
  /** The admin POST always supplies the selected store. Only the scheduler runs across stores. */
  branchId?: string;
  force?: boolean;
  /** Cron/GitHub GET: send cat or already-notified heartbeat when nothing pending */
  sendHeartbeatOnEmpty?: boolean;
  /** Enforce same-day idempotency (skip LINE if cron already succeeded today) */
  enforceDayIdempotency?: boolean;
  trigger_source?: ReminderTriggerSource;
};

function obsBase(
  trigger: ReminderTriggerSource,
  started: Date
): Pick<ReminderRunObservability, "trigger_source" | "started_at" | "taipei_date"> {
  return {
    trigger_source: trigger,
    started_at: started.toISOString(),
    taipei_date: taipeiDateString(started),
  };
}

function finalizeObs(
  partial: ReturnType<typeof obsBase> &
    Partial<ReminderRunObservability> & {
      reservation_count: number;
      sent_count: number;
      skipped_count: number;
      guest_sent_count: number;
      result: ReminderRunObservability["result"];
      heartbeat: ReminderHeartbeat;
      heartbeat_keys?: string[];
      duplicate: boolean;
      error?: string | null;
      error_class?: string | null;
      accepted_count?: number;
      rejected_count?: number;
      provider_rejected_count?: number;
    },
  started: Date
): ReminderRunObservability & { reminder_evidence: ReturnType<typeof buildReminderRunEvidence> } {
  const finished = new Date();
  const accepted_count = partial.accepted_count ?? (partial.result === "error" ? 0 : partial.sent_count);
  const rejected_count = partial.rejected_count ?? (partial.result === "error" ? 1 : 0);
  const provider_rejected_count = partial.provider_rejected_count ?? rejected_count;
  const delivery_certainty: ReminderRunObservability["delivery_certainty"] =
    accepted_count > 0
      ? "delivery_unknown"
      : provider_rejected_count > 0
        ? "rejected_by_line"
        : "not_attempted";
  const observability: ReminderRunObservability = {
    trigger_source: partial.trigger_source,
    started_at: partial.started_at,
    finished_at: finished.toISOString(),
    duration_ms: finished.getTime() - started.getTime(),
    reservation_count: partial.reservation_count,
    sent_count: partial.sent_count,
    skipped_count: partial.skipped_count,
    guest_sent_count: partial.guest_sent_count,
    result: partial.result,
    error: partial.error ?? null,
    heartbeat: partial.heartbeat,
    heartbeat_keys: partial.heartbeat_keys ?? [],
    taipei_date: partial.taipei_date,
    duplicate: partial.duplicate,
    accepted_count,
    rejected_count,
    delivery_certainty,
  };
  const reminder_evidence = buildReminderRunEvidence({
    invoked_at: observability.started_at,
    source: mapTriggerToSource(observability.trigger_source),
    candidate_reservation_count: observability.reservation_count,
    recipient_count: Math.max(observability.sent_count, observability.guest_sent_count),
    message_attempt_count: accepted_count + rejected_count,
    accepted_count,
    rejected_count,
    provider_rejected_count,
    duplicate_suppressed_count: observability.duplicate ? 1 : 0,
    result:
      observability.result === "error" && rejected_count > 0 && accepted_count > 0
        ? "partial"
        : observability.result === "error"
          ? "error"
          : observability.result === "duplicate_skip"
            ? "duplicate_skip"
            : observability.result === "schedule_window_skip"
              ? "schedule_window_skip"
            : observability.result === "empty_cat"
              ? "empty_cat"
              : observability.result === "already_notified"
                ? "already_notified"
                : observability.result === "no_eligible"
                  ? "no_eligible"
                : accepted_count > 0 && rejected_count > 0
                  ? "partial"
                  : "sent",
    error: observability.error,
    error_class: partial.error_class ?? null,
  });
  return { ...observability, reminder_evidence };
}

/** Core handler used by GET (cron) and POST (manual). */
export async function runSendLineReminder(
  options: SendLineReminderOptions = {}
): Promise<NextResponse> {
  const force = options.force ?? false;
  const { branchId } = options;
  const scoped = branchId !== undefined;
  const sendHeartbeatOnEmpty = !scoped && !!options.sendHeartbeatOnEmpty;
  const enforceDayIdempotency = !scoped && !!options.enforceDayIdempotency;
  const trigger_source = options.trigger_source ?? "manual";
  const started = new Date();
  const base = obsBase(trigger_source, started);

  const schedule = reminderScheduleWindow(trigger_source, started);
  if (!schedule.allowed) {
    const observability = finalizeObs(
      {
        ...base,
        reservation_count: 0,
        sent_count: 0,
        skipped_count: 0,
        guest_sent_count: 0,
        result: "schedule_window_skip",
        heartbeat: "none",
        duplicate: false,
        error: null,
      },
      started
    );
    return NextResponse.json({
      ok: true,
      sent: 0,
      message: `略過非預定提醒時段（${schedule.window}，台北 ${schedule.localTime}）`,
      ...observability,
    });
  }

  if (!isAdminConfigured()) {
    const observability = finalizeObs(
      {
        ...base,
        reservation_count: 0,
        sent_count: 0,
        skipped_count: 0,
        guest_sent_count: 0,
        result: "error",
        heartbeat: "none",
        duplicate: false,
        error: "後端未設定 SUPABASE_SERVICE_ROLE_KEY",
      },
      started
    );
    return NextResponse.json({ ok: false, ...observability }, { status: 503 });
  }

  try {
    // Same-day idempotency for scheduled triggers (cron / github backup)
    if (enforceDayIdempotency) {
      const prior = await findSuccessfulSendLineRunToday(started);
      if (prior) {
        const observability = finalizeObs(
          {
            ...base,
            reservation_count: 0,
            sent_count: 0,
            skipped_count: 0,
            guest_sent_count: 0,
            result: "duplicate_skip",
            heartbeat: "duplicate_skip",
            duplicate: true,
            error: null,
          },
          started
        );
        return NextResponse.json({
          ok: true,
          sent: 0,
          message: `今日（${observability.taipei_date}）提醒已執行過，略過重送`,
          prior_run_id: prior.id,
          ...observability,
        });
      }
    }

    const branches = (await fetchBranches()) as BranchRow[];
    const activeBranches = branches.filter((b) => b.line_group_id && (!scoped || b.id === branchId));
    if (scoped && (!branchId || activeBranches.length !== 1 || !activeBranches[0]?.line_group_id?.trim())) {
      return NextResponse.json({ ok: false, error: "無法確認分店或專屬 LINE 群組，未發送。" }, { status: 409 });
    }
    const useLegacyMode = activeBranches.length === 0;
    const candidates = (await fetchReservationsForReminder(force, branchId)) as Record<string, unknown>[];
    // Check both delivery paths before counts, recipient grouping, claims or mutations.
    const allRows = scoped ? candidates.filter((row) => {
      const { room, branch_id } = row as ReminderReservationShape;
      return room?.branch_id === branchId && (branch_id == null || branch_id === branchId)
        && (room.branch == null || room.branch.id === branchId);
    }) : candidates;
    let totalSent = 0;
    let line_rejected = 0;
    let provider_rejected = 0;
    let staffError: string | undefined;
    let firstErrorClass: string | undefined;
    const recordFailure = (errorSummary: string | undefined, errorClass: string | undefined) => {
      if (!staffError && errorSummary) staffError = errorSummary;
      if (!firstErrorClass && errorClass) firstErrorClass = errorClass;
    };
    let heartbeat: ReminderHeartbeat = "none";
    const heartbeat_keys: string[] = [];
    let skipped_count = 0;
    const hasEligibleGuests = allRows.some(
      (row) => Boolean(row.line_user_id) && !row.d1_guest_reminder_sent_at
    );

    if (useLegacyMode) {
      if (!isLineConfigured()) {
        staffError = "未設定 LINE_CHANNEL_ACCESS_TOKEN 或 LINE_GROUP_ID";
        firstErrorClass = "line_config_missing";
        if (!hasEligibleGuests) {
          const observability = finalizeObs(
            {
              ...base,
              reservation_count: allRows.length,
              sent_count: 0,
              skipped_count: 0,
              guest_sent_count: 0,
              result: "error",
              heartbeat: "none",
              duplicate: false,
              error: staffError,
              error_class: firstErrorClass,
              provider_rejected_count: 0,
            },
            started
          );
          return NextResponse.json({ ok: false, ...observability }, { status: 503 });
        }
        line_rejected += 1;
        console.error(`[send-line] 店家群組通知未設定，改繼續發送客人提醒: ${staffError}`);
      } else if (allRows.length === 0) {
        if (sendHeartbeatOnEmpty) {
          const allTomorrow = await fetchTomorrowsReservations();
          const tomorrowRows = (allTomorrow ?? []) as Record<string, unknown>[];
          const tomorrowCount = tomorrowRows.length;
          skipped_count = tomorrowCount;
          if (tomorrowRows.length === 0) {
            if (await sendInformationalMessage(emptyCatMessage(), "legacy-group:empty_cat", started)) {
              heartbeat = "cat";
              heartbeat_keys.push("legacy-group:empty_cat");
            }
          } else {
            const heartbeatCount = await pushTextToGroups(
              alreadyNotifiedCronMessage(tomorrowCount, started),
              activeBranches,
              true,
              "legacy-group:already_notified",
              started
            );
            if (heartbeatCount > 0) {
              heartbeat = "already_notified";
              heartbeat_keys.push("legacy-group:already_notified");
            }
          }
        }
        const result =
          heartbeat === "cat"
            ? "empty_cat"
            : heartbeat === "already_notified"
              ? "already_notified"
              : "no_eligible";
        const heartbeatSent = heartbeat === "cat" || heartbeat === "already_notified" ? 1 : 0;
        const observability = finalizeObs(
          {
            ...base,
            reservation_count: skipped_count,
            sent_count: heartbeatSent,
            skipped_count,
            guest_sent_count: 0,
            result,
            heartbeat,
            heartbeat_keys,
            duplicate: false,
          },
          started
        );
        return NextResponse.json({
          ok: true,
          sent: heartbeatSent,
          message_count: heartbeatSent,
          message: "沒有尚未通知的明日訂位（可能已全部發送過）",
          ...observability,
        });
      } else {
        const result = await pushDigestToGroup(allRows, null, "📅 明日訂位提醒");
        totalSent = result.sent;
        line_rejected += result.errors;
        provider_rejected += result.providerRejected;
        recordFailure(result.firstError, result.firstErrorClass);
        heartbeat = result.sent > 0 ? "digest" : "none";
      }
    } else {
      const matchedIds = new Set<string>();
      let allTomorrow: Record<string, unknown>[] | null = null;
      if (sendHeartbeatOnEmpty) {
        if (allRows.length === 0) {
          allTomorrow = (await fetchTomorrowsReservations()) as Record<string, unknown>[];
        } else {
          try {
            allTomorrow = (await fetchTomorrowsReservations()) as Record<string, unknown>[];
          } catch (error) {
            line_rejected += 1;
            const classified = classifyReminderFailure("staff", "pre_send", error);
            recordFailure(classified.safe_summary, classified.error_class);
            console.error(`[send-line] 空分店心跳查詢失敗，不影響訂位與客人提醒: ${safeLineDeliveryError(error)}`);
          }
        }
      }

      for (const branch of activeBranches) {
        const groupId = branch.line_group_id!;
        const branchRows = allRows.filter((r) => scoped
          ? r.is_notified !== true
          : reservationMatchesBranch(r as ReminderReservationShape, branch)
        );

        if (branchRows.length === 0) {
          if (sendHeartbeatOnEmpty && allTomorrow) {
            const branchTomorrow = allTomorrow.filter((r: Record<string, unknown>) =>
              reservationMatchesBranch(r as ReminderReservationShape, branch)
            );
            if (branchTomorrow.length === 0) {
              const sent = await sendInformationalMessageToGroup(
                emptyCatMessage(),
                groupId,
                branch.name,
                `${groupId}:empty_cat`,
                started
              );
              if (sent) {
                heartbeat = heartbeat === "digest" ? "digest" : "cat";
                heartbeat_keys.push(`${groupId}:empty_cat`);
              }
            } else {
              skipped_count += branchTomorrow.length;
              const sent = await sendInformationalMessageToGroup(
                alreadyNotifiedCronMessage(branchTomorrow.length, started),
                groupId,
                branch.name,
                `${groupId}:already_notified`,
                started
              );
              if (sent) {
                if (heartbeat !== "digest") heartbeat = "already_notified";
                heartbeat_keys.push(`${groupId}:already_notified`);
              }
            }
          }
          continue;
        }

        const result = await pushDigestToGroup(branchRows, groupId, "📅 明日訂位提醒");
        for (const r of branchRows) matchedIds.add(r.id as string);
        totalSent += result.sent;
        line_rejected += result.errors;
        provider_rejected += result.providerRejected;
        recordFailure(result.firstError, result.firstErrorClass);
        heartbeat = result.sent > 0 ? "digest" : heartbeat;
      }

      const unmatched = scoped ? [] : allRows.filter((r) => !matchedIds.has(r.id as string));
      if (unmatched.length > 0) {
        if (isLineConfigured()) {
          const result = await pushDigestToGroup(unmatched, null, "📅 明日訂位提醒（未設定分店群組）");
          totalSent += result.sent;
          line_rejected += result.errors;
          provider_rejected += result.providerRejected;
          recordFailure(result.firstError, result.firstErrorClass);
          heartbeat = result.sent > 0 ? "digest" : heartbeat;
          console.warn(
            `[send-line] multi-branch: ${unmatched.length} row(s) fell back to LINE_GROUP_ID`
          );
        } else {
          console.error(
            `[send-line] multi-branch: ${unmatched.length} pending tomorrow reservation(s) matched no line_group_id and LINE_GROUP_ID unset`
          );
        }
      }
    }

    // Paid guest reminders are batched per recipient. The separate marker prevents
    // a group-only success from suppressing a guest retry after a LINE failure.
    let guest_sent_count = 0;
    let guest_rejected = 0;
    const guestSigningOk = isLookupSigningConfigured();
    const guestRows = allRows.filter(
      (row) => row.line_user_id && !row.d1_guest_reminder_sent_at
    );
    const guestSkippedForSigning = guestSigningOk ? 0 : guestRows.length;
    if (guestSkippedForSigning > 0) {
      console.error("[send-line] guest signing unconfigured; skipping guest reminders");
      guestRows.length = 0;
    }
    // One digest per guest per store: each store's own LINE account sends its bookings.
    const guestByUser = new Map<string, Record<string, unknown>[]>();
    for (const row of guestRows) {
      const room = row.room as { branch_id?: string; branch?: { id?: string; name?: string } } | undefined;
      const branch = room?.branch_id ?? room?.branch?.id ?? room?.branch?.name ?? "";
      const key = `${String(row.line_user_id)}\u0000${branch}`;
      const rows = guestByUser.get(key) ?? [];
      rows.push(row);
      guestByUser.set(key, rows);
    }
    for (const rows of guestByUser.values()) {
      const lineUserId = String(rows[0]!.line_user_id);
      for (let offset = 0; offset < rows.length; offset += REMINDER_DIGEST_CAROUSEL_MAX) {
        const rowChunk = rows.slice(offset, offset + REMINDER_DIGEST_CAROUSEL_MAX);
        let claimed: ClaimedRow[] = [];
        let accepted = false;
        let stage: ReminderFailureStage = "pre_send";
        try {
          const claims = await claimRows(
            rowChunk,
            "d1_guest",
            reminderDate(rowChunk[0]!),
            "guest",
            lineUserId
          );
          if (claims.toSend.length === 0) continue;
          claimed = claims.toSend;
          const flexRows = claimed.map(({ row }) => {
            const room = row.room as { name?: string; branch?: { name?: string } } | undefined;
            const reservationId = String(row.id);
            return {
              leadLabel: "明日",
              branchName: room?.branch?.name ?? "昇昇咖啡",
              roomName: room?.name ?? null,
              startTime: String(row.start_time),
              endTime: String(row.end_time),
              bookingCode: (row.booking_code as string | null) ?? null,
              confirmAttendanceUrl: `${BOOKING_ORIGIN}/book/confirm-visit?token=${encodeURIComponent(signAttendanceToken(reservationId))}`,
              lookupToken: signLookupToken(reservationId),
            };
          });
          const [flex] = buildGuestReminderDigestFlexChunks(flexRows);
          const part = rows.length > REMINDER_DIGEST_CAROUSEL_MAX
            ? `（${Math.floor(offset / REMINDER_DIGEST_CAROUSEL_MAX) + 1}/${Math.ceil(rows.length / REMINDER_DIGEST_CAROUSEL_MAX)}）`
            : "";
          stage = "provider_send";
          await sendLineFlexMessage(lineUserId, `明日訂位提醒${part}`, flex!, { reservationId: String(claimed[0]!.row.id) });
          accepted = true;
          stage = "post_accept";
          guest_sent_count += 1;
          await settleClaims(claimed, "sent");
          await Promise.all(
            claimed.map(({ row }) =>
              updateReservationAdmin(String(row.id), {
                d1_guest_reminder_sent_at: new Date().toISOString(),
              })
            )
          );
        } catch (error) {
          guest_rejected += 1;
          const classified = classifyReminderFailure("guest", stage, error);
          if (classified.provider_rejected) provider_rejected += 1;
          recordFailure(classified.safe_summary, classified.error_class);
          if (claimed.length > 0) {
            await settleClaimsBestEffort(claimed, accepted ? "sent" : "failed", error);
          }
          console.error(`[send-line] 客人摘要傳送失敗: ${safeLineDeliveryError(error)}`);
        }
      }
    }

    const totalRejected = line_rejected + guest_rejected;
    const heartbeatSent = heartbeat === "cat" || heartbeat === "already_notified" ? 1 : 0;
    const totalMessages = totalSent + guest_sent_count + heartbeatSent;
    const result: ReminderRunObservability["result"] =
      totalRejected > 0 && totalSent + guest_sent_count > 0
        ? "partial"
        : totalRejected > 0
          ? "error"
          : totalSent > 0 || guest_sent_count > 0
          ? "sent"
          : heartbeat === "cat"
            ? "empty_cat"
            : heartbeat === "already_notified" || allRows.length > 0
              ? "already_notified"
              : "no_eligible";

    const observability = finalizeObs(
      {
        ...base,
        reservation_count: allRows.length + skipped_count,
        sent_count: totalMessages,
        skipped_count: skipped_count + (allRows.length === 0 ? 0 : 0),
        guest_sent_count,
        result,
        heartbeat,
        heartbeat_keys,
        duplicate: false,
        accepted_count:
          totalMessages,
        rejected_count: totalRejected,
        provider_rejected_count: provider_rejected,
        ...(staffError ? { error: staffError } : {}),
        ...(firstErrorClass ? { error_class: firstErrorClass } : {}),
      },
      started
    );

    // reservation_count should reflect tomorrow active set when we know it
    if (allRows.length > 0) {
      observability.reservation_count = allRows.length;
      observability.skipped_count = 0;
    }

    return NextResponse.json({
      ok: totalRejected === 0 && guestSkippedForSigning === 0,
      ...(guestSkippedForSigning > 0
        ? { warning: "guest_signing_unconfigured", guest_skipped_signing: guestSkippedForSigning }
        : {}),
      sent: totalMessages,
      message_count: totalMessages,
      errors: line_rejected + guest_rejected,
      message:
        totalMessages === 0
          ? "沒有尚未通知的明日訂位（可能已全部發送過）"
          : `已發送 ${totalMessages} 則 LINE 訊息（LINE accepted≠delivered）`,
      ...observability,
    });
  } catch (err) {
    const message = errorToDetail(err);
    console.error("[send-line] Error:", message);
    const observability = finalizeObs(
      {
        ...base,
        reservation_count: 0,
        sent_count: 0,
        skipped_count: 0,
        guest_sent_count: 0,
        result: "error",
        heartbeat: "none",
        duplicate: false,
        error: message,
        error_class: "runtime_error",
        accepted_count: 0,
        rejected_count: 1,
        provider_rejected_count: 0,
      },
      started
    );
    return NextResponse.json({ ok: false, ...observability }, { status: 500 });
  }
}
