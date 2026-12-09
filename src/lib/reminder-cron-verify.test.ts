import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { verifyReminderCron } from "./reminder-cron-verify";
import { alreadyNotifiedCronMessage } from "./send-line-reminder";

vi.mock("./line-notify", () => ({ isLineConfigured: () => true }));
vi.mock("./supabase-admin", () => ({ isAdminConfigured: () => true }));

describe("verify contract helpers", () => {
  it("heartbeat copy is non-empty for already notified", () => {
    expect(alreadyNotifiedCronMessage(1).length).toBeGreaterThan(10);
  });
});

const now = new Date("2026-12-09T13:30:00Z");
const mainRun = {
  started_at: "2026-12-09T12:02:00Z",
  finished_at: "2026-12-09T12:03:00Z",
  status: "completed",
  result: "sent",
  guest_sent_count: 2,
};

function stubDatabase(primaryResponse: Response) {
  const requests: URL[] = [];
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
    const url = new URL(input instanceof Request ? input.url : input);
    requests.push(url);
    if (url.pathname.endsWith("/reservations")) return Response.json([{ id: "synthetic", is_notified: false }]);
    if (url.pathname.endsWith("/branches")) return Response.json([]);
    if (url.searchParams.get("select") === "id") return Response.json([{ id: "synthetic" }]);
    if (url.searchParams.has("metadata->>trigger_source")) return primaryResponse;
    return Response.json([{
      started_at: "2026-12-09T13:18:00Z",
      status: "completed",
      metadata: { trigger_source: "github", result: "duplicate_skip", sent_count: 0 },
    }]);
  });
  return requests;
}

describe("read-only D−1 reminder diagnostics", () => {
  beforeEach(() => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://synthetic.invalid");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "synthetic");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("shows today's primary outcome alongside a later backup skip", async () => {
    const requests = stubDatabase(Response.json([mainRun]));
    const report = await verifyReminderCron(now);

    expect(report.last_send_line).toMatchObject({ trigger_source: "github", result: "duplicate_skip" });
    expect(report.today_primary_send_line).toEqual(mainRun);
    expect(report.diagnosis.join(" ")).not.toContain("sent=0");
    const query = requests.find((url) => url.searchParams.has("metadata->>trigger_source"))!.searchParams;
    expect(query.get("job_name")).toBe("eq.send-line");
    expect(query.get("metadata->>trigger_source")).toBe("eq.cron");
    expect(query.getAll("started_at")).toEqual(["gte.2026-12-08T16:00:00.000Z", "lte.2026-12-09T13:30:00.000Z"]);
    expect(query.get("status")).toBe("in.(completed,failed)");
    expect(query.get("finished_at")).toBe("not.is.null");
    expect(query.get("metadata->>duplicate")).toBe("isdistinct.true");
    expect(query.getAll("metadata->>result")).toEqual(["isdistinct.duplicate_skip", "isdistinct.schedule_window_skip"]);
    expect(query.get("order")).toBe("started_at.desc");
    expect(query.get("limit")).toBe("1");
  });

  it("preserves a primary failure and a missing count", async () => {
    const failed = { ...mainRun, status: "failed", result: null, guest_sent_count: null };
    stubDatabase(Response.json([failed]));
    const report = await verifyReminderCron(now);
    expect(report.last_send_line?.result).toBe("duplicate_skip");
    expect(report.today_primary_send_line).toEqual(failed);
  });

  it("distinguishes a missing primary run from a query error", async () => {
    stubDatabase(Response.json([]));
    const absent = await verifyReminderCron(now);
    expect(absent.today_primary_send_line).toBeNull();
    expect(absent.diagnosis.join(" ")).not.toContain("無法查詢今日主要 LINE 排程");

    stubDatabase(Response.json({ code: "PGRST100", message: "synthetic failure" }, { status: 400 }));
    const failed = await verifyReminderCron(now);
    expect(failed.today_primary_send_line).toBeNull();
    expect(failed.diagnosis.join(" ")).toContain("無法查詢今日主要 LINE 排程");
  });
});
