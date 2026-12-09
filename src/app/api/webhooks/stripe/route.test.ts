import { NextRequest } from "next/server";
import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  writeIntentStatus: vi.fn(),
  confirmDeposit: vi.fn(),
}));

vi.mock("@/lib/stripe", () => ({
  isStripeEnabled: () => true,
  stripe: {
    webhooks: {
      constructEvent: () => ({
        type: "payment_intent.succeeded",
        data: { object: { id: "pi_fixture", metadata: { reservationId: "reservation-fixture" } } },
      }),
    },
  },
}));
vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({ from: () => ({ update: () => ({ eq: mocks.writeIntentStatus }) }) }),
}));
vi.mock("@/lib/deposit-paid", () => ({
  verifyStripeIntentForReservation: async () => ({ ok: true }),
  markDepositPaid: mocks.confirmDeposit,
}));
vi.mock("@/lib/ops-log", () => ({ logOps: () => undefined }));

import { POST } from "./route";

function deliverSucceededEvent() {
  return POST(new NextRequest("http://localhost/api/webhooks/stripe", { method: "POST", body: "{}" }));
}

beforeEach(() => {
  mocks.writeIntentStatus.mockReset().mockResolvedValue({ error: null });
  mocks.confirmDeposit.mockReset().mockResolvedValue({ changed: true, notification: null });
});

it("fails delivery when the payment ledger write fails, without marking the booking paid", async () => {
  mocks.writeIntentStatus.mockResolvedValueOnce({ error: { message: "temporary ledger write failure" } });

  const response = await deliverSucceededEvent();

  expect(response.status).toBe(500);
  expect(await response.json()).toEqual({ error: "處理 webhook 失敗" });
  expect(mocks.confirmDeposit).not.toHaveBeenCalled();
});

it("asks Stripe to retry when the deposit write fails and acknowledges a successful retry", async () => {
  mocks.confirmDeposit.mockRejectedValueOnce(new Error("temporary reservation write failure"));

  const failure = await deliverSucceededEvent();
  expect(failure.status).toBe(500);
  expect(await failure.json()).toEqual({ error: "處理 webhook 失敗" });

  const retry = await deliverSucceededEvent();
  expect(retry.status).toBe(200);
  expect(await retry.json()).toEqual({ received: true });
  expect(mocks.confirmDeposit).toHaveBeenCalledTimes(2);
  expect(mocks.confirmDeposit).toHaveBeenLastCalledWith("reservation-fixture", "stripe_webhook", {}, "stripe");
});
