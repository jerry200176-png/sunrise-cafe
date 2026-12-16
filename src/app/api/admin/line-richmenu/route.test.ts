import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";

const mocks = vi.hoisted(() => ({ requirePermission: vi.fn(), publish: vi.fn(async () => "richmenu-1"), remove: vi.fn(async () => {}) }));
vi.mock("@/lib/admin-api-auth", () => ({ requirePermission: mocks.requirePermission }));
vi.mock("@/lib/line-richmenu", () => ({ publishRichMenu: mocks.publish, removeRichMenu: mocks.remove }));
const rollout = vi.hoisted(() => vi.fn());
vi.mock("@/lib/line-richmenu-rollout", () => ({ daanMenu: rollout }));

import { POST } from "./route";

const STORE = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const USER = "U" + "a".repeat(32);
const post = (body: unknown) => POST(new NextRequest("http://localhost/api/admin/line-richmenu", { method: "POST", body: JSON.stringify(body) }));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.requirePermission.mockResolvedValue(null);
  vi.spyOn(console, "info").mockImplementation(() => {});
  vi.stubEnv("LINE_CUSTOMER_ACCESS_TOKEN", "default-token");
  vi.stubEnv("LINE_CHANNEL_ACCESS_TOKEN", "staff-group-token");
  vi.stubEnv("LINE_BRANCH_CUSTOMER_BOTS", JSON.stringify([{ branch_id: STORE, name: "同德店", secret: "s", token: "store-token" }]));
});
afterEach(() => vi.unstubAllEnvs());

describe("POST /api/admin/line-richmenu", () => {
  const version = "a".repeat(64);
  const request = (body: unknown) => POST(new NextRequest("http://localhost/api/admin/line-richmenu", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  }));

  it("only the owner can inspect, publish, or restore Daan", async () => {
    for (const action of ["inspect-daan", "publish-daan", "restore-daan"]) {
      mocks.requirePermission.mockResolvedValueOnce(NextResponse.json({}, { status: 403 }));
      expect((await request({ action, expectedVersion: version })).status).toBe(403);
      expect(mocks.requirePermission).toHaveBeenLastCalledWith(expect.anything(), "line:audit");
    }
    expect(rollout).not.toHaveBeenCalled();
  });

  it("does not accept a stale browser request, an unguarded switch, or scope overrides", async () => {
    expect((await post({ action: "publish-daan", expectedVersion: version })).status).toBe(400);
    for (const action of ["publish-daan", "restore-daan"]) {
      for (const extra of [{}, { expectedVersion: "bad" }, { expectedVersion: version, userId: USER }, { expectedVersion: version, branchId: STORE }]) {
        expect((await request({ action, ...extra })).status).toBe(400);
      }
    }
    expect(rollout).not.toHaveBeenCalled();
  });

  it("keeps the default customer account separate, excludes upstream errors and never falls back to legacy publishing", async () => {
    rollout.mockResolvedValueOnce({ version, changed: false });
    const res = await request({ action: "inspect-daan" });
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({ ok: true, version, changed: false });
    expect(rollout).toHaveBeenCalledWith("default-token", "inspect-daan", undefined);
    rollout.mockRejectedValueOnce(new Error("do-not-forward"));
    const failed = await request({ action: "publish-daan", expectedVersion: version });
    expect(failed.status).toBe(502);
    expect(await failed.text()).not.toContain("do-not-forward");
    expect(mocks.publish).not.toHaveBeenCalled();
    expect(mocks.remove).not.toHaveBeenCalled();
  });

  it("is owner-only (line:audit) and does not call LINE when denied", async () => {
    mocks.requirePermission.mockResolvedValue(NextResponse.json({ error: "Forbidden" }, { status: 403 }));
    expect((await post({ action: "publish" })).status).toBe(403);
    expect(mocks.requirePermission).toHaveBeenCalledWith(expect.anything(), "line:audit");
    expect(mocks.publish).not.toHaveBeenCalled();
  });

  it("publishes to one user for a trial, or to everyone, on the default customer account", async () => {
    expect(await (await post({ action: "publish", userId: USER })).json()).toMatchObject({ ok: true, scope: "user", richMenuId: "richmenu-1" });
    expect(mocks.publish).toHaveBeenLastCalledWith("default-token", USER);
    expect(await (await post({ action: "publish" })).json()).toMatchObject({ ok: true, scope: "all" });
    expect(mocks.publish).toHaveBeenLastCalledWith("default-token", undefined);
  });

  it("uses a store's own account, and never another account for a store without one", async () => {
    await post({ action: "remove", branchId: STORE });
    expect(mocks.remove).toHaveBeenCalledWith("store-token", undefined);
    const res = await post({ action: "publish", branchId: "99999999-bbbb-4ccc-8ddd-eeeeeeeeeeee" });
    expect(res.status).toBe(400);
    expect(mocks.publish).not.toHaveBeenCalled();
  });

  it("rejects unknown actions and malformed user ids before calling LINE", async () => {
    expect((await post({ action: "delete-all" })).status).toBe(400);
    expect((await post({ action: "publish", userId: "all" })).status).toBe(400);
    expect(mocks.publish).not.toHaveBeenCalled();
  });

  it("reports a LINE failure as 502 with the short reason only", async () => {
    mocks.publish.mockRejectedValueOnce(new Error("LINE POST /v2/bot/richmenu → 401"));
    const res = await post({ action: "publish" });
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ ok: false, error: "LINE POST /v2/bot/richmenu → 401" });
  });
});
