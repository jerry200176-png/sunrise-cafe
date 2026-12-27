import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ from: vi.fn(), observeRejection: vi.fn() }));
vi.mock("@/lib/supabase-admin", () => ({ supabaseAdmin: () => ({ from: mocks.from }) }));
vi.mock("@/lib/line-provider-observability", () => ({
  observeLineProviderRejection: mocks.observeRejection,
}));

import { sendLineFlexMessage } from "./line";

const TONGDE = "11111111-2222-4333-8444-555555555555";
const chain = (data: unknown) => {
  const c = { select: () => c, eq: () => c, maybeSingle: async () => ({ data, error: null }) };
  return c;
};
const authOf = () => ((globalThis.fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0]![1] as RequestInit).headers as Record<string, string>;

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("LINE_CUSTOMER_ACCESS_TOKEN", "daan-token");
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200 })));
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("customer push picks the store's own LINE account", () => {
  it("without branch accounts configured: default account, no database lookup", async () => {
    await sendLineFlexMessage("U1", "alt", { type: "bubble" } as never, { reservationId: "res-1" });
    expect(authOf().Authorization).toBe("Bearer daan-token");
    expect(mocks.from).not.toHaveBeenCalled();
  });

  it("a reservation at 同德店 is sent from 同德店's account", async () => {
    vi.stubEnv("LINE_BRANCH_CUSTOMER_BOTS", JSON.stringify([{ branch_id: TONGDE, name: "同德店", secret: "s", token: "td-token" }]));
    mocks.from.mockReturnValue(chain({ room: { branch_id: TONGDE } }));
    await sendLineFlexMessage("U1", "alt", { type: "bubble" } as never, { reservationId: "res-1", retryKey: "k1" });
    expect(mocks.from).toHaveBeenCalledWith("reservations");
    expect(authOf()).toMatchObject({ Authorization: "Bearer td-token", "X-Line-Retry-Key": "k1" });
  });

  it("a room notification resolves the store from the room", async () => {
    vi.stubEnv("LINE_BRANCH_CUSTOMER_BOTS", JSON.stringify([{ branch_id: TONGDE, name: "同德店", secret: "s", token: "td-token" }]));
    mocks.from.mockReturnValue(chain({ branch_id: TONGDE }));
    await sendLineFlexMessage("U1", "alt", { type: "bubble" } as never, { roomId: "room-1" });
    expect(mocks.from).toHaveBeenCalledWith("rooms");
    expect(authOf().Authorization).toBe("Bearer td-token");
  });

  it("大安店 reservations (no own account) keep the default account", async () => {
    vi.stubEnv("LINE_BRANCH_CUSTOMER_BOTS", JSON.stringify([{ branch_id: TONGDE, name: "同德店", secret: "s", token: "td-token" }]));
    mocks.from.mockReturnValue(chain({ room: { branch_id: "99999999-2222-4333-8444-555555555555" } }));
    await sendLineFlexMessage("U1", "alt", { type: "bubble" } as never, { reservationId: "res-2" });
    expect(authOf().Authorization).toBe("Bearer daan-token");
  });
});

describe("customer push provider acceptance and rejection handling", () => {
  it("reconciles HTTP 409 as accepted only when x-line-accepted-request-id is non-empty", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(JSON.stringify({ message: "Conflict" }), {
            status: 409,
            headers: { "x-line-accepted-request-id": "req-accepted-123" },
          })
      )
    );

    await expect(
      sendLineFlexMessage("U1", "alt", { type: "bubble" } as never, { retryKey: "rk-1" })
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
      sendLineFlexMessage("U1", "alt", { type: "bubble" } as never, { retryKey: "rk-2" })
    ).rejects.toThrow(/LINE push 失敗：409/);
    expect(mocks.observeRejection).toHaveBeenCalledWith({
      channel: "customer",
      operation: "push",
      status: 409,
      retryKey: "rk-2",
    });
  });

  it("rejects HTTP 429 quota failures and records provider rejection", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ message: "Monthly limit reached" }), { status: 429 }))
    );

    await expect(
      sendLineFlexMessage("U1", "alt", { type: "bubble" } as never, { retryKey: "rk-429" })
    ).rejects.toThrow(/LINE push 失敗：429/);
    expect(mocks.observeRejection).toHaveBeenCalledWith({
      channel: "customer",
      operation: "push",
      status: 429,
      retryKey: "rk-429",
    });
  });
});
