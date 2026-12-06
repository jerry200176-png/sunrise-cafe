import {
  buildPaymentFlex,
  buildReminderFlex,
  buildWaitlistFlex,
  buildReviewInviteFlex,
  buildReviewInviteMessage,
  WAITLIST_CONFIRM_WINDOW_MINUTES,
} from "@/lib/line-cards";
import type { LineFlexContainer } from "@/lib/line-flex";
import { observeLineProviderRejection } from "@/lib/line-provider-observability";
import { LineSendError, lineHttpFailure } from "@/lib/line-send-error";
import { branchCustomerBots, customerTokenForBranch } from "@/lib/customer-line-bots";
import { branchIdForReservation, branchIdForRoom } from "@/lib/branch-line-group";
import { supabaseAdmin } from "@/lib/supabase-admin";

export {
  buildPaymentFlex,
  buildReminderFlex,
  buildWaitlistFlex,
  buildReviewInviteFlex,
  buildReviewInviteMessage,
  WAITLIST_CONFIRM_WINDOW_MINUTES,
};
export { buildPaymentMessage } from "@/lib/payment-message";
export type { BranchPaymentConfig } from "@/lib/payment-message";
export type { LineFlexContainer } from "@/lib/line-flex";

const PUSH_URL = "https://api.line.me/v2/bot/message/push";
const REPLY_URL = "https://api.line.me/v2/bot/message/reply";

export type LineCustomerSendOptions = {
  retryKey?: string;
  /** Which store's customer account sends it: the reservation's branch, or a branch directly. */
  reservationId?: string;
  roomId?: string;
  branchId?: string | null;
};

/** Token of the sending store's customer account; the default account when none is configured. */
async function customerSendToken(options?: LineCustomerSendOptions): Promise<string | undefined> {
  if (branchCustomerBots().length === 0) return process.env.LINE_CUSTOMER_ACCESS_TOKEN;
  const db = supabaseAdmin();
  const branchId = options?.branchId
    ?? (options?.reservationId ? await branchIdForReservation(db, options.reservationId) : null)
    ?? (options?.roomId ? await branchIdForRoom(db, options.roomId) : null);
  return customerTokenForBranch(branchId);
}

async function lineCustomerFetch(
  body: Record<string, unknown>,
  options?: LineCustomerSendOptions
): Promise<void> {
  let token: string | undefined;
  try {
    token = await customerSendToken(options);
  } catch {
    throw new LineSendError("無法確認客人 LINE 帳號", "not_sent");
  }
  if (!token) throw new LineSendError("LINE_CUSTOMER_ACCESS_TOKEN 未設定", "not_sent");

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Authorization: `Bearer ${token}`,
  };
  if (options?.retryKey) {
    headers["X-Line-Retry-Key"] = options.retryKey;
  }

  const res = await fetch(PUSH_URL, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });

  if (res.status === 409 && options?.retryKey && res.headers.get("x-line-accepted-request-id")) {
    const acceptedReqId = res.headers.get("x-line-accepted-request-id");
    console.info(
      `[line] 409 Conflict: retryKey ${options.retryKey} already accepted by LINE Platform (acceptedReqId: ${acceptedReqId})`
    );
    return;
  }

  if (!res.ok) {
    // The status classifies acceptance; never wait on or expose the provider body.
    try { void res.body?.cancel().catch(() => {}); } catch { /* Body already locked. */ }
    observeLineProviderRejection({
      channel: "customer",
      operation: "push",
      status: res.status,
      retryKey: options?.retryKey,
    });
    throw new LineSendError(`LINE push 失敗：${res.status}`, lineHttpFailure(res.status));
  }
}

export async function sendLineMessage(
  lineUserId: string,
  text: string,
  options?: LineCustomerSendOptions
): Promise<void> {
  await lineCustomerFetch(
    {
      to: lineUserId,
      messages: [{ type: "text", text }],
    },
    options
  );
}

export async function sendLineFlexMessage(
  lineUserId: string,
  altText: string,
  contents: LineFlexContainer,
  options?: LineCustomerSendOptions
): Promise<void> {
  await lineCustomerFetch(
    {
      to: lineUserId,
      messages: [{ type: "flex", altText, contents }],
    },
    options
  );
}

/** Webhook 回覆 Flex 卡片（客人 Bot） */
export async function replyLineFlexMessage(
  replyToken: string,
  altText: string,
  contents: LineFlexContainer,
  /** Token of the account that received the event (a reply token only works with its own channel). */
  channelToken?: string
): Promise<void> {
  const token = channelToken ?? process.env.LINE_CUSTOMER_ACCESS_TOKEN;
  if (!token) return;

  const res = await fetch(REPLY_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      replyToken,
      messages: [{ type: "flex", altText, contents }],
    }),
  });

  if (!res.ok) {
    const text = await res.text();
    observeLineProviderRejection({ channel: "customer", operation: "reply", status: res.status });
    throw new Error(`LINE reply flex 失敗：${res.status} ${text}`);
  }
}

/** Webhook 回覆任意訊息（快速回覆按鈕、carousel）；一次最多 5 則 */
export async function replyLineMessages(
  replyToken: string,
  messages: Record<string, unknown>[],
  channelToken?: string
): Promise<void> {
  const token = channelToken ?? process.env.LINE_CUSTOMER_ACCESS_TOKEN;
  if (!token) return;

  const res = await fetch(REPLY_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ replyToken, messages }),
  });

  if (!res.ok) {
    const text = await res.text();
    observeLineProviderRejection({ channel: "customer", operation: "reply", status: res.status });
    throw new Error(`LINE reply 失敗：${res.status} ${text}`);
  }
}

/** Webhook 回覆純文字（僅用於無 replyToken 或 fallback） */
export async function replyLineTextMessage(replyToken: string, text: string, channelToken?: string): Promise<void> {
  const token = channelToken ?? process.env.LINE_CUSTOMER_ACCESS_TOKEN;
  if (!token) return;

  const res = await fetch(REPLY_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      replyToken,
      messages: [{ type: "text", text }],
    }),
  });

  if (!res.ok) {
    const textBody = await res.text();
    observeLineProviderRejection({ channel: "customer", operation: "reply", status: res.status });
    throw new Error(`LINE reply 失敗：${res.status} ${textBody}`);
  }
}
