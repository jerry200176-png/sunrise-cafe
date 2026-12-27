import { beforeEach, describe, expect, it, vi } from "vitest";

const { calls, result } = vi.hoisted(() => ({
  calls: [] as unknown[][],
  result: { data: [] as Record<string, unknown>[], error: null as unknown },
}));

vi.mock("@supabase/supabase-js", () => ({
  createClient: () => {
    const builder: Record<string, unknown> = {};
    for (const m of ["from", "select", "eq", "neq", "not", "lt", "gt"]) {
      builder[m] = (...args: unknown[]) => {
        calls.push([m, ...args]);
        return builder;
      };
    }
    builder.then = (resolve: (v: unknown) => void) => resolve(result);
    return builder;
  },
}));

import { getBlockedSlots, hasSlotConflict } from "./supabase-admin";

describe("hasSlotConflict", () => {
  beforeEach(() => {
    calls.length = 0;
    result.data = [];
  });

  it("ignores cancelled and no_show bookings, matching the DB exclusion constraint", async () => {
    await hasSlotConflict("room", "2026-10-22T02:00:00Z", "2026-10-22T04:00:00Z", "self");
    expect(calls).toContainEqual(["not", "status", "in", "(cancelled,no_show)"]);
    expect(calls).not.toContainEqual(["neq", "status", "cancelled"]);
    expect(calls).toContainEqual(["neq", "id", "self"]);
  });

  it("reports a conflict when an active overlapping booking exists", async () => {
    result.data = [{ id: "other" }];
    expect(await hasSlotConflict("room", "a", "b")).toBe(true);
    result.data = [];
    expect(await hasSlotConflict("room", "a", "b")).toBe(false);
  });
});

describe("getBlockedSlots", () => {
  beforeEach(() => {
    calls.length = 0;
    result.data = [];
  });

  it("releases the same statuses as hasSlotConflict, so a no-show slot is offered again", async () => {
    await hasSlotConflict("room", "a", "b");
    const released = calls.find(([m]) => m === "not");
    calls.length = 0;
    await getBlockedSlots("branch", "2026-10-22");
    expect(calls.find(([m]) => m === "not")).toEqual(released);
    expect(calls).toContainEqual(["eq", "room.branch_id", "branch"]);
  });

  it("covers the Taipei calendar day and returns only room and times", async () => {
    const slot = { room_id: "r1", start_time: "2026-10-22T02:00:00Z", end_time: "2026-10-22T04:00:00Z" };
    result.data = [{ ...slot, room: { branch_id: "branch" } }];
    expect(await getBlockedSlots("branch", "2026-10-22")).toEqual([slot]);
    expect(calls).toContainEqual(["lt", "start_time", "2026-10-22T16:00:00.000Z"]);
    expect(calls).toContainEqual(["gt", "end_time", "2026-10-21T16:00:00.000Z"]);
  });
});
