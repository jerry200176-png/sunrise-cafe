import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { sendLineFlexToBranchGroup, buildPaymentPendingReviewGroupFlex } from "@/lib/line-notify";
import {
  DEFAULT_PAYMENT_KEYWORDS,
  isPaymentMessage,
  extractBookingCode,
} from "@/lib/payment-keywords";
import {
  getPaymentSubmissionOutcome,
  PAYMENT_IMAGE_PAYLOAD,
  type PaymentEventSource,
} from "@/lib/payment-events";
import { buildLineImagePayload } from "@/lib/payment-event-payload";
import { countPendingPaymentEventsForReservation, firstPendingPaymentEventId } from "@/lib/payment-events-admin";
import { logPayment } from "@/lib/payment-log";
import { logOps } from "@/lib/ops-log";
import {
  parseLineBindPayload,
  phonesMatchReservation,
} from "@/lib/line-bind";
import { showLineLoading,
  replyLineFlexMessage,
  replyLineMessages,
  replyLineTextMessage,
} from "@/lib/line";
import {
  buildGuestBindSuccessFlex,
  buildGuestBindErrorFlex,
  buildGuestPaymentPendingFlex,
} from "@/lib/line-cards";
import { sendDepositPaymentRequest } from "@/lib/payment-request-line";
import { groupJoinedMessage, matchWebhookBot, replyGroupText } from "@/lib/line-group-bots";
import { matchCustomerBotSignature } from "@/lib/customer-line-bots";
import { branchLineGroupIdForReservation } from "@/lib/branch-line-group";
import { menuMessage, parseBookingPostback } from "@/lib/line-booking-menu";
import { assistantFacts, bookingReply } from "@/lib/line-booking-chat";
import { aiAssistantEnabled, askAssistant, worthAnswering } from "@/lib/line-ai-assistant";

/** AI 客服最多等 12 秒；給足時間，避免回覆被平台中斷。 */
export const maxDuration = 30;
/** 一次 webhook 最多讓 AI 回一則，其餘事件（付款回報、訂位代號）不會被拖到逾時。 */
const MAX_AI_ANSWERS_PER_WEBHOOK = 1;
const MENU_WORDS = new Set(["訂位", "我要訂位", "預約", "我要預約", "選單"]);

async function fetchPaymentKeywords(): Promise<string[]> {
  try {
    const res = await fetch(
      `${process.env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/settings?id=eq.app&select=payment_keywords`,
      {
        headers: {
          apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
          Authorization: `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY!}`,
        },
        cache: "no-store",
      }
    );
    if (!res.ok) return DEFAULT_PAYMENT_KEYWORDS;
    const arr = await res.json();
    const kws = Array.isArray(arr) ? arr[0]?.payment_keywords : null;
    return Array.isArray(kws) && kws.length > 0 ? kws : DEFAULT_PAYMENT_KEYWORDS;
  } catch {
    return DEFAULT_PAYMENT_KEYWORDS;
  }
}

function supabaseAdmin() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  );
}

/** The customer account that received the event: the default one (大安店) or a store's own. */
type GuestAccount = { token?: string; branchId: string | null };
const DEFAULT_ACCOUNT: GuestAccount = { branchId: null };

async function replyMessage(replyToken: string, text: string, account: GuestAccount = DEFAULT_ACCOUNT) {
  try {
    await replyLineTextMessage(replyToken, text, account.token);
  } catch (err) {
    console.error("[webhook] replyMessage failed:", err);
  }
}

async function replyFlex(
  replyToken: string,
  altText: string,
  contents: Record<string, unknown>,
  account: GuestAccount = DEFAULT_ACCOUNT
) {
  try {
    await replyLineFlexMessage(replyToken, altText, contents, account.token);
  } catch (err) {
    console.error("[webhook] replyFlex failed:", err);
    await replyMessage(replyToken, altText, account);
  }
}

async function handleBookingCode(userId: string, rawText: string, replyToken?: string, account: GuestAccount = DEFAULT_ACCOUNT) {
  const payload = parseLineBindPayload(rawText);
  if (!payload) return;

  const { data: reservation, error } = await supabaseAdmin()
    .from("reservations")
    .select("id, status, phone")
    .eq("booking_code", payload.bookingCode)
    .single();

  if (error || !reservation) {
    console.log(`[webhook] booking code not found: ${payload.bookingCode}`);
    if (replyToken) {
      await replyFlex(replyToken, "查無此訂位代號", buildGuestBindErrorFlex("not_found"), account);
    }
    return;
  }

  if (!payload.phone) {
    if (replyToken) {
      await replyFlex(replyToken, "請驗證手機號碼", buildGuestBindErrorFlex("phone_prompt"), account);
    }
    return;
  }

  if (!reservation.phone || !phonesMatchReservation(reservation.phone, payload.phone)) {
    if (replyToken) {
      await replyFlex(replyToken, "手機號碼不符", buildGuestBindErrorFlex("phone_mismatch"), account);
    }
    return;
  }

  const { error: updateErr } = await supabaseAdmin()
    .from("reservations")
    .update({ line_user_id: userId })
    .eq("phone", reservation.phone)
    .neq("status", "cancelled");
  if (updateErr) console.error("[webhook] update line_user_id failed:", updateErr);
  else console.log(`[webhook] bound line_user_id for phone ${reservation.phone}`);

  // If already confirmed with price, deliver the payment Flex now (once)
  const payment = await sendDepositPaymentRequest(reservation.id, { force: false });
  const paymentSentNow = payment.result === "sent";
  const confirmed =
    reservation.status === "confirmed" || paymentSentNow || payment.result === "skipped_already_sent";

  if (replyToken) {
    await replyFlex(
      replyToken,
      confirmed ? "LINE 已連結" : "訂位代號已收到",
      buildGuestBindSuccessFlex({
        confirmed,
        paymentSent: paymentSentNow,
      }),
      account
    );
  }
}

type PaymentReservation = {
  id: string;
  booking_code: string;
  customer_name: string;
  start_time: string;
  end_time: string;
};

async function findPaymentReservation(
  userId: string,
  rawText: string,
  branchId: string | null
): Promise<PaymentReservation | null> {
  const codeInMessage = extractBookingCode(rawText);
  if (codeInMessage) {
    const { data } = await supabaseAdmin()
      .from("reservations")
      .select("id, booking_code, customer_name, start_time, end_time, line_user_id")
      .eq("booking_code", codeInMessage)
      .in("status", ["confirmed", "pending"])
      .eq("is_deposit_paid", false)
      .single();
    if (!data || data.line_user_id !== userId) return null;
    return data;
  }

  // A message to a store's own account only matches that store's bookings.
  let query = supabaseAdmin()
    .from("reservations")
    .select(branchId ? "id, booking_code, customer_name, start_time, end_time, room:rooms!inner(branch_id)" : "id, booking_code, customer_name, start_time, end_time")
    .eq("line_user_id", userId);
  if (branchId) query = query.eq("room.branch_id", branchId);
  const { data } = await query
    .in("status", ["confirmed", "pending"])
    .eq("is_deposit_paid", false)
    .order("start_time", { ascending: true })
    .limit(1)
    .single();

  return (data as PaymentReservation | null) ?? null;
}

async function handlePaymentReport(
  userId: string,
  rawText: string,
  source: PaymentEventSource,
  replyToken?: string,
  keywords: string[] = DEFAULT_PAYMENT_KEYWORDS,
  account: GuestAccount = DEFAULT_ACCOUNT
) {
  const reservation = await findPaymentReservation(userId, rawText, account.branchId);

  if (!reservation) return;
  if (source === "line_text" && !isPaymentMessage(rawText, keywords)) return;

  const outcome = getPaymentSubmissionOutcome(source);
  if (outcome !== "pending_review") return;

  // A report is already waiting: still store this message (screenshot, last five digits) so staff see it
  // on /admin/payments, but do not notify the group or the guest a second time.
  let alreadyPending = false;
  try {
    const pending = await countPendingPaymentEventsForReservation(reservation.id);
    if (pending > 0) {
      alreadyPending = true;
      logPayment("payment_event.duplicate_skipped", {
        reservation_id: reservation.id,
        booking_code: reservation.booking_code,
        pending_count: pending,
      });
    }
  } catch (dupErr) {
    console.error("[webhook] pending count check failed:", dupErr);
  }

  const { data: created, error: eventErr } = await supabaseAdmin().from("payment_events").insert({
    reservation_id: reservation.id,
    source,
    status: "pending_review",
    raw_payload: rawText,
  }).select("id").single();
  if (eventErr) {
    logPayment("payment_event.insert_failed", {
      reservation_id: reservation.id,
      error: eventErr.message,
    });
    if (replyToken) {
      await replyMessage(
        replyToken,
        "已收到您的訊息，但系統暫時無法記錄，請稍後再試或聯繫店家。",
        account
      );
    }
    return;
  }

  logPayment("payment_event.created", {
    reservation_id: reservation.id,
    booking_code: reservation.booking_code,
    source,
  });

  if (alreadyPending) return;

  // Two messages at once (a screenshot plus "已匯款") both pass the check above. Only the earliest row notifies.
  try {
    const first = await firstPendingPaymentEventId(reservation.id);
    if (first && created?.id && first !== created.id) {
      logPayment("payment_event.duplicate_skipped", { reservation_id: reservation.id, booking_code: reservation.booking_code, reason: "not_earliest_pending" });
      return;
    }
  } catch (dupErr) {
    // Unknown is treated as first: a repeated notice is better than a payment nobody hears about.
    console.error("[webhook] first pending check failed:", dupErr);
  }

  try {
    const flex = buildPaymentPendingReviewGroupFlex({
      customerName: reservation.customer_name,
      bookingCode: reservation.booking_code,
    });
    await sendLineFlexToBranchGroup(
      `付款待確認：${reservation.customer_name}`,
      flex,
      await branchLineGroupIdForReservation(supabaseAdmin(), reservation.id)
    );
  } catch (err) {
    console.error("[webhook] group pending-review notify failed:", err);
  }

  if (replyToken) {
    await replyFlex(
      replyToken,
      "付款已收到",
      buildGuestPaymentPendingFlex({ bookingCode: reservation.booking_code }),
      account
    );
  }
}

export async function POST(request: NextRequest) {
  const rawBody = await request.text();
  const signature = request.headers.get("x-line-signature") ?? "";

  // Default customer account (LINE_CHANNEL_SECRET), a branch staff-group bot, or a store's own customer account.
  const bot = matchWebhookBot(rawBody, signature);
  const storeAccount = bot ? null : matchCustomerBotSignature(rawBody, signature);
  if (!bot && !storeAccount) {
    logOps("webhook", "webhook.signature_failed", {});
    console.error("[webhook] signature verification failed");
    return new NextResponse("Forbidden", { status: 403 });
  }

  let payload: {
    events: {
      type: string;
      replyToken?: string;
      source: { userId?: string; type?: string; groupId?: string };
      message?: { type: string; id?: string; text?: string };
      postback?: { data?: string; params?: { date?: string } };
    }[];
  };

  try {
    payload = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ ok: true });
  }

  // Read once, and only when a message needs it: a booking button press does not wait for this.
  let keywords: Promise<string[]> | undefined;
  const paymentKeywords = () => (keywords ??= fetchPaymentKeywords());

  const events = payload.events ?? [];
  let aiAnswers = 0;
  for (const event of events) {
    // Any group bot added to a group reports that group's ID so staff can paste it into the branch.
    if (event.type === "join" && event.source.type === "group" && event.source.groupId && event.replyToken) {
      // Reply with the token of the channel that signed this webhook (the default secret is the 大安 customer account's).
      const token = bot?.kind === "extra" ? bot.bot.token : storeAccount ? storeAccount.token : process.env.LINE_CUSTOMER_ACCESS_TOKEN;
      if (token) {
        await replyGroupText(token, event.replyToken, groupJoinedMessage(event.source.groupId)).catch((err) =>
          console.error("[webhook] group join reply failed:", err instanceof Error ? err.message : err)
        );
      }
      logOps("webhook", "webhook.event_handled", { route: "line", event_type: "join", bot: bot?.kind === "extra" ? bot.bot.name : storeAccount ? storeAccount.name : "default" });
      continue;
    }
    // Branch staff bots only report group IDs; their chat is never read as guest payment reports.
    if (bot?.kind === "extra") continue;
    const account: GuestAccount = storeAccount
      ? { token: storeAccount.token, branchId: storeAccount.branchId }
      : DEFAULT_ACCOUNT;
    const userId = event.source.userId;
    const replyToken = event.replyToken;
    if (!userId) continue;

    // 聊天室訂位：按鈕（postback）走訂位流程。只回覆，不推播。
    if (event.type === "postback" && event.source.type === "user" && replyToken) {
      try {
        // The guest sees LINE's loading animation at once, so a slow answer does not look like a dead button.
        const [messages] = await Promise.all([
          bookingReply(parseBookingPostback(event.postback?.data ?? "", event.postback?.params?.date), { userId, branchId: account.branchId }),
          showLineLoading(userId, account.token),
        ]);
        await replyLineMessages(replyToken, messages, account.token);
        logOps("webhook", "webhook.event_handled", { route: "line", event_type: event.type, handler: "booking_chat" });
      } catch (err) {
        logOps("webhook", "webhook.event_error", { user_id: userId, error: err instanceof Error ? err.message : String(err) });
        console.error("[webhook] booking chat error:", err);
        await replyMessage(replyToken, "系統忙碌中，請稍後再試，或直接到官網訂位。", account);
      }
      continue;
    }
    if (event.type !== "message") continue;

    try {
      const msgType = event.message?.type;

      if (msgType === "image") {
        const messageId = event.message?.id;
        const payloadText = messageId ? buildLineImagePayload(messageId) : PAYMENT_IMAGE_PAYLOAD;
        await handlePaymentReport(userId, payloadText, "line_image", replyToken, await paymentKeywords(), account);
        logOps("webhook", "webhook.event_handled", {
          route: "line",
          msg_type: "image",
          event_type: event.type,
        });
        continue;
      }

      if (msgType !== "text") continue;

      const rawText = event.message?.text?.trim() ?? "";
      if (!rawText) continue;

      // 系統關鍵字：打「訂位」「選單」叫出主選單（沒有底部選單時的入口）。
      if (MENU_WORDS.has(rawText) && event.source.type === "user" && replyToken) {
        await replyLineMessages(replyToken, [menuMessage()], account.token);
        logOps("webhook", "webhook.event_handled", { route: "line", msg_type: "text", event_type: event.type, handler: "menu_keyword" });
        continue;
      }

      // 打「我的ID」回自己的 LINE userId（只回給本人），給後台指定「選單試用對象」用。
      if (rawText.toUpperCase() === "我的ID" && event.source.type === "user" && replyToken) {
        await replyMessage(replyToken, `你的 LINE ID：\n${userId}`, account);
        logOps("webhook", "webhook.event_handled", { route: "line", msg_type: "text", event_type: event.type, handler: "my_id" });
        continue;
      }

      const bookingCode = extractBookingCode(rawText);
      if (bookingCode) {
        await handleBookingCode(userId, rawText, replyToken, account);
        logOps("webhook", "webhook.event_handled", {
          route: "line",
          msg_type: "text",
          event_type: event.type,
          handler: "booking_code",
        });
      } else if (aiAnswers < MAX_AI_ANSWERS_PER_WEBHOOK && aiAssistantEnabled() && event.source.type === "user" && replyToken && worthAnswering(rawText) && !isPaymentMessage(rawText, await paymentKeywords())) {
        // AI 客服：不是訂位代號、也不是付款回報的文字才交給 AI。它只回答，訂位仍走按鈕。
        aiAnswers += 1;
        const started = performance.now();
        const ctx = { userId, branchId: account.branchId };
        const answer = await askAssistant({ accountKey: account.branchId ?? "default", userId, question: rawText, facts: () => assistantFacts(ctx) });
        const elapsed = Math.round(performance.now() - started);
        let delivery = answer.text === null ? "not_sent" : "not_configured";
        // AI 答不了就不回：不送固定句，訊息留在聊天室給店員（#601）。
        if (answer.text !== null && (account.token || process.env.LINE_CUSTOMER_ACCESS_TOKEN)) {
          try {
            await replyLineMessages(replyToken, [menuMessage(answer.text)], account.token);
            delivery = "accepted";
          } catch {
            // The provider may already have accepted this single-use reply. Do not retry or log its payload.
            delivery = "unknown";
          }
        }
        logOps("webhook", delivery === "accepted" || delivery === "not_sent" ? "webhook.event_handled" : "webhook.event_error", {
          route: "line", msg_type: "text", event_type: "message", handler: "ai_assistant",
          attempt_id: crypto.randomUUID(), outcome: answer.outcome, assistant_ms: elapsed,
          delivery, duration_ms: Math.round(performance.now() - started), ...answer.usage,
        });
      } else {
        await handlePaymentReport(userId, rawText, "line_text", replyToken, await paymentKeywords(), account);
        logOps("webhook", "webhook.event_handled", {
          route: "line",
          msg_type: "text",
          event_type: event.type,
          handler: "payment_report",
        });
      }
    } catch (err) {
      logOps("webhook", "webhook.event_error", {
        user_id: userId,
        error: err instanceof Error ? err.message : String(err),
      });
      console.error("[webhook] event processing error:", err);
    }
  }

  if (events.length > 0) {
    logOps("webhook", "webhook.event_ok", {
      route: "line",
      event_count: events.length,
    });
  }

  return NextResponse.json({ ok: true });
}
