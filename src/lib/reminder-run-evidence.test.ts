import { describe, expect, it } from "vitest";
import {
  buildReminderRunEvidence,
  classifyReminderFailure,
  opaqueRecipientId,
} from "./reminder-run-evidence";

describe("reminder-run-evidence", () => {
  it("marks empty booking day as succeeded_with_zero_work", () => {
    const e = buildReminderRunEvidence({
      invoked_at: "2026-07-19T12:00:00.000Z",
      source: "vercel_cron",
      candidate_reservation_count: 0,
      recipient_count: 0,
      message_attempt_count: 1,
      accepted_count: 1,
      rejected_count: 0,
      result: "empty_cat",
    });
    expect(e.status).toBe("succeeded_with_zero_work");
    expect(e.delivery_certainty).toBe("delivery_unknown");
  });

  it("never claims delivered — accepted means delivery_unknown", () => {
    const e = buildReminderRunEvidence({
      invoked_at: "2026-07-19T12:00:00.000Z",
      source: "vercel_cron",
      candidate_reservation_count: 3,
      recipient_count: 2,
      message_attempt_count: 2,
      accepted_count: 2,
      rejected_count: 0,
      result: "sent",
    });
    expect(e.status).toBe("succeeded");
    expect(e.delivery_certainty).toBe("delivery_unknown");
    expect(e.unknown_delivery_count).toBe(2);
  });

  it("classifies LINE rejection as failed/partial", () => {
    const e = buildReminderRunEvidence({
      invoked_at: "2026-07-19T12:00:00.000Z",
      source: "manual",
      candidate_reservation_count: 2,
      recipient_count: 2,
      message_attempt_count: 2,
      accepted_count: 1,
      rejected_count: 1,
      result: "partial",
    });
    expect(e.status).toBe("partial");
  });

  it("duplicate suppress does not look like zero-booking success", () => {
    const e = buildReminderRunEvidence({
      invoked_at: "2026-07-19T12:00:00.000Z",
      source: "github_backup",
      candidate_reservation_count: 0,
      recipient_count: 0,
      message_attempt_count: 0,
      accepted_count: 0,
      rejected_count: 0,
      duplicate_suppressed_count: 1,
      result: "duplicate_skip",
    });
    expect(e.status).toBe("duplicate_skip");
    expect(e.duplicate_suppressed_count).toBe(1);
  });

  it("classifies an out-of-window scheduled run as policy skipped", () => {
    const e = buildReminderRunEvidence({
      invoked_at: "2026-09-04T16:52:31.938Z",
      source: "github_backup",
      candidate_reservation_count: 0,
      recipient_count: 0,
      message_attempt_count: 0,
      accepted_count: 0,
      rejected_count: 0,
      result: "schedule_window_skip",
    });
    expect(e.status).toBe("skipped_by_policy");
    expect(e.delivery_certainty).toBe("not_attempted");
  });

  it("opaques recipient ids and redacts LINE user-looking tokens in errors", () => {
    expect(opaqueRecipientId("U" + "a".repeat(32)).startsWith("rcp_")).toBe(true);
    const e = buildReminderRunEvidence({
      invoked_at: "2026-07-19T12:00:00.000Z",
      source: "manual",
      candidate_reservation_count: 0,
      recipient_count: 0,
      message_attempt_count: 1,
      accepted_count: 0,
      rejected_count: 1,
      result: "error",
      error: "push failed for Uaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    });
    expect(e.safe_error_summary).not.toMatch(/Uaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/);
    expect(e.safe_error_summary).toContain("[redacted_line_user]");
  });

  it("classifies LINE HTTP status separately from pre-send and post-accept failures and redacts PII/tokens", () => {
    const quota = classifyReminderFailure(
      "staff",
      "provider_send",
      new Error("LINE API 錯誤 (429): monthly limit reached Bearer secret_tok_123 0912345678")
    );
    expect(quota.error_class).toBe("line_http_429");
    expect(quota.provider_rejected).toBe(true);
    expect(quota.safe_summary).toContain("staff:provider_send:");
    expect(quota.safe_summary).not.toContain("secret_tok_123");
    expect(quota.safe_summary).not.toContain("0912345678");

    const guestAuth = classifyReminderFailure(
      "guest",
      "provider_send",
      new Error("LINE push 失敗：401 invalid token")
    );
    expect(guestAuth.error_class).toBe("line_http_401");
    expect(guestAuth.provider_rejected).toBe(true);

    const pre = classifyReminderFailure("staff", "pre_send", new Error("ledger claim timeout"));
    expect(pre.error_class).toBe("pre_send_error");
    expect(pre.provider_rejected).toBe(false);

    const post = classifyReminderFailure("guest", "post_accept", new Error("db settle timeout"));
    expect(post.error_class).toBe("post_accept_error");
    expect(post.provider_rejected).toBe(false);

    const evidence = buildReminderRunEvidence({
      invoked_at: "2026-12-29T13:16:22.000Z",
      source: "github_backup",
      candidate_reservation_count: 2,
      recipient_count: 0,
      message_attempt_count: 1,
      accepted_count: 0,
      rejected_count: 1,
      provider_rejected_count: 0,
      result: "error",
      error: pre.safe_summary,
      error_class: pre.error_class,
    });
    expect(evidence.delivery_certainty).toBe("not_attempted");
    expect(evidence.error_class).toBe("pre_send_error");
    expect(evidence.safe_error_summary).toContain("staff:pre_send:");
  });

  it("extracts and redacts messages from plain-object PostgREST errors", () => {
    const pgErr = {
      code: "PGRST116",
      message: "ledger claim failed for user@example.com",
      details: "line_user_id=U0123456789abcdef0123456789abcdef",
    };
    const res = classifyReminderFailure("staff", "pre_send", pgErr);
    expect(res.error_class).toBe("pre_send_error");
    expect(res.provider_rejected).toBe(false);
    expect(res.safe_summary).toContain("ledger claim failed for [redacted_email]");
    expect(res.safe_summary).toContain("[PGRST116]");
    expect(res.safe_summary).toContain("[redacted_line_user]");
    expect(res.safe_summary).not.toContain("[object Object]");
    expect(res.safe_summary).not.toContain("user@example.com");
  });
});
