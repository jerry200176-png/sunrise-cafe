import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  observeRejection: vi.fn(),
  tokenForGroup: vi.fn(async (_groupId: string, fallback: string) => fallback),
}));

vi.mock("@/lib/line-provider-observability", () => ({
  observeLineProviderRejection: mocks.observeRejection,
}));

vi.mock("@/lib/line-group-bots", () => ({
  tokenForGroup: mocks.tokenForGroup,
}));

import { sendLineMessageToGroup } from "./line-notify";

describe("group push provider acceptance and rejection handling", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("LINE_CHANNEL_ACCESS_TOKEN", "group-token");
    vi.stubEnv("LINE_GROUP_ID", "G1");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("reconciles HTTP 409 as accepted only when x-line-accepted-request-id is non-empty", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(JSON.stringify({ message: "Conflict" }), {
            status: 409,
            headers: { "x-line-accepted-request-id": "group-req-1" },
          })
      )
    );

    await expect(
      sendLineMessageToGroup("hello", "G1", { retryKey: "grp-rk-1" })
    ).resolves.toBeUndefined();
    expect(mocks.observeRejection).not.toHaveBeenCalled();
  });

  it.each([
    ["missing header", {}],
    ["blank header", { "x-line-accepted-request-id": "   " }],
  ])("rejects HTTP 409 without provider acceptance evidence (%s)", async (_label, headers) => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(JSON.stringify({ message: "Conflict" }), {
            status: 409,
            headers: headers as Record<string, string>,
          })
      )
    );

    await expect(
      sendLineMessageToGroup("hello", "G1", { retryKey: "grp-rk-2" })
    ).rejects.toThrow(/LINE API 錯誤 \(409\)/);
    expect(mocks.observeRejection).toHaveBeenCalledWith({
      channel: "group",
      operation: "push",
      status: 409,
      retryKey: "grp-rk-2",
    });
  });

  it("rejects HTTP 429 quota failures and records provider rejection", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ message: "Quota exceeded" }), { status: 429 }))
    );

    await expect(
      sendLineMessageToGroup("hello", "G1", { retryKey: "grp-rk-429" })
    ).rejects.toThrow(/LINE API 錯誤 \(429\)/);
    expect(mocks.observeRejection).toHaveBeenCalledWith({
      channel: "group",
      operation: "push",
      status: 429,
      retryKey: "grp-rk-429",
    });
  });
});
