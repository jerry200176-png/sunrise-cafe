import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ADMIN_SESSION_COOKIE, createSignedAdminSession } from "@/lib/admin-api-auth";
import { runCronJob } from "@/lib/job-runs";
import { NextRequest, NextResponse } from "next/server";

vi.mock("@/lib/job-runs", () => ({ runCronJob: vi.fn(async (_name, job) => job()) }));
vi.mock("@/lib/cron-request-auth", () => ({ authorizeCronGet: vi.fn(() => ({ ok: true })) }));
vi.mock("@/lib/send-line-reminder", () => ({ runSendLineReminder: vi.fn(async () => NextResponse.json({ ok: true })) }));
vi.mock("@/lib/reminder-trigger-source", () => ({ resolveReminderTriggerSource: vi.fn((_request, method) => method === "GET" ? "cron" : "manual") }));
vi.mock("@/lib/bootstrap-migrations", () => ({ runBootstrapMigrations: vi.fn(async () => {}) }));

import { GET, POST } from "./route";
import { authorizeCronGet } from "@/lib/cron-request-auth";
import { runSendLineReminder } from "@/lib/send-line-reminder";
import { runBootstrapMigrations } from "@/lib/bootstrap-migrations";

describe("scheduled reminder route", () => {
  beforeEach(() => vi.clearAllMocks());

  it("disables informational heartbeats while preserving scheduled reminders and day deduplication", async () => {
    const response = await GET(new NextRequest("http://localhost/api/admin/reminders/send-line"));
    expect(response.status).toBe(200);
    expect(runCronJob).toHaveBeenCalledWith("send-line", expect.any(Function), { trigger_source: "cron" });
    expect(runSendLineReminder).toHaveBeenCalledWith({
      force: false,
      sendHeartbeatOnEmpty: false,
      enforceDayIdempotency: true,
      trigger_source: "cron",
    });
  });

  it("does not invoke reminders or bootstrap after denied cron authentication", async () => {
    vi.mocked(authorizeCronGet).mockReturnValueOnce({ ok: false, response: NextResponse.json({}, { status: 401 }) });
    const response = await GET(new NextRequest("http://localhost/api/admin/reminders/send-line"));
    expect(response.status).toBe(401);
    expect(runBootstrapMigrations).not.toHaveBeenCalled();
    expect(runSendLineReminder).not.toHaveBeenCalled();
  });

});

describe("manual branch reminders", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("ADMIN_PASSWORD", "test-only");
    vi.stubEnv("SESSION_SECRET", "test-session");
  });
  afterEach(() => { vi.unstubAllEnvs(); });

  async function manual(body?: string, role: "staff" | "owner" = "staff") {
    const token = await createSignedAdminSession("test-session", 3600, {
      sub: "user", role, branch_ids: role === "owner" ? null : ["b1"],
    });
    return POST(new NextRequest("http://localhost/api/admin/reminders/send-line", {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie: `${ADMIN_SESSION_COOKIE}=${token}` },
      body,
    }));
  }

  it.each([undefined, "{", "null", "{}", '{"branch_id":["b1"]}', '{"branch_id":" "}'])(
    "rejects missing or invalid selection before any side effect (%s)", async (body) => {
      expect((await manual(body, "owner")).status).toBe(400);
      expect(runBootstrapMigrations).not.toHaveBeenCalled();
      expect(runCronJob).not.toHaveBeenCalled();
      expect(runSendLineReminder).not.toHaveBeenCalled();
    }
  );

  it("denies a store the staff member cannot manage", async () => {
    expect((await manual('{"branch_id":"b2"}')).status).toBe(403);
    expect(runBootstrapMigrations).not.toHaveBeenCalled();
    expect(runCronJob).not.toHaveBeenCalled();
    expect(runSendLineReminder).not.toHaveBeenCalled();
  });

  it.each(["owner", "staff"] as const)("keeps the %s run out of the daily scheduled success list", async (role) => {
    expect((await manual('{"branch_id":"b1"}', role)).status).toBe(200);
    expect(runCronJob).toHaveBeenCalledWith("send-line-manual", expect.any(Function), {
      trigger_source: "manual", notifyFailure: false,
    });
    expect(runSendLineReminder).toHaveBeenCalledWith({
      branchId: "b1",
      force: false,
      trigger_source: "manual",
      sendHeartbeatOnEmpty: false,
      enforceDayIdempotency: false,
    });
  });
});
