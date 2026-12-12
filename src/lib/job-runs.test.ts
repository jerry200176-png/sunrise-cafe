import { beforeEach, describe, expect, it, vi } from "vitest";
import vercel from "../../vercel.json";
import { fetchCronJobSummaries } from "./job-runs";

const fixture = vi.hoisted(() => ({ configured: true, rows: [] as Record<string, unknown>[] }));
vi.mock("@/lib/supabase-admin", () => ({ isAdminConfigured: () => fixture.configured }));
vi.mock("@supabase/supabase-js", () => ({
  createClient: () => {
    const query = {
      select: () => query,
      limit: async () => ({ error: null }),
      gte: () => query,
      order: async () => ({ data: fixture.rows, error: null }),
    };
    return { from: () => query };
  },
}));

describe("job-runs module", () => {
  beforeEach(() => {
    fixture.configured = true;
    fixture.rows = [];
  });

  it("returns no history when persistence is unconfigured", async () => {
    fixture.configured = false;
    expect(await fetchCronJobSummaries()).toEqual({ ready: false, jobs: [] });
  });

  it("shows each scheduled reminder exactly once even without any history", async () => {
    const prefix = "/api/admin/reminders/";
    const paths = vercel.crons.map(cron => cron.path).filter(path => path.startsWith(prefix));
    const names = [...new Set(paths.map(path => path.slice(prefix.length)))].sort();
    expect(names.length).toBeGreaterThan(0);
    const result = await fetchCronJobSummaries();
    expect(result.ready).toBe(true);
    expect(result.jobs.map(job => job.job_name).sort()).toEqual(names);
    expect(result.jobs.every(job => job.runs_7d === 0 && job.failed_7d === 0)).toBe(true);
  });

  it("counts failures per job and uses only that job's latest result", async () => {
    fixture.rows = [
      { job_name: "deploy-health", status: "failed" },
      { job_name: "send-line", status: "completed", items_processed: 2 },
      { job_name: "send-line", status: "failed" },
    ];
    const { jobs } = await fetchCronJobSummaries();
    expect(jobs.find(job => job.job_name === "send-line")).toMatchObject({
      last_status: "completed", last_items_processed: 2, runs_7d: 2, failed_7d: 1,
    });
    expect(jobs.find(job => job.job_name === "deploy-health")).toMatchObject({
      last_status: "failed", runs_7d: 1, failed_7d: 1,
    });
  });
});
