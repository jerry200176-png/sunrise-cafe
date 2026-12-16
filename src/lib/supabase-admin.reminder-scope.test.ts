import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fetchReservationsForReminder } from "./supabase-admin";

describe("reminder reservation queries", () => {
  const queries: URLSearchParams[] = [];
  beforeEach(() => {
    queries.length = 0;
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://local.invalid");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "mock-only");
    vi.stubGlobal("fetch", vi.fn(async (url: string | URL) => {
      queries.push(new URL(url).searchParams);
      // Simulate the compatibility query that runs before the guest marker migration.
      return queries.length === 1
        ? Response.json({ message: "d1_guest_reminder_sent_at unavailable" }, { status: 400 })
        : Response.json([]);
    }));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("narrows the root rows in both manual queries via the embedded room", async () => {
    await fetchReservationsForReminder(false, "b1");
    expect(queries).toHaveLength(2);
    for (const params of queries) {
      expect(params.get("select")).toContain("room:rooms!inner(");
      expect(params.get("room.branch_id")).toBe("eq.b1");
      expect(params.get("status")).toBe("in.(pending,confirmed)");
    }
  });

  it("keeps both cron queries across stores", async () => {
    await fetchReservationsForReminder();
    expect(queries).toHaveLength(2);
    for (const params of queries) {
      expect(params.get("select")).toContain("room:rooms(");
      expect(params.has("room.branch_id")).toBe(false);
    }
  });
});
