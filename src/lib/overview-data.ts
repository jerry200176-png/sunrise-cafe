import type { SupabaseClient } from "@supabase/supabase-js";
import {
  summarizeBusiness,
  taipeiMonthRange,
  type MetricOrder,
  type MetricReservation,
} from "@/lib/business-metrics";
import {
  summarizeReturningGuests,
  type GuestHistoryRow,
} from "@/lib/returning-guest-metrics";

type Page<T> = PromiseLike<{ data: T[] | null; error: { message: string } | null }>;

/** PostgREST 單次最多回 1000 筆，分頁取完，避免月底數字被悄悄截斷。 */
export async function fetchAll<T>(page: (from: number, to: number) => Page<T>) {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await page(from, from + 999);
    if (error) throw new Error(error.message);
    out.push(...(data ?? []));
    if (!data || data.length < 1000) return out;
  }
}

export type ReportSettlement = { room_fee: number; kind?: string | null };
export type RoomInfo = { id: string; name: string; branch_id: string; branch: { name: string } | { name: string }[] | null };
export type ReportReservation = MetricReservation & {
  room: RoomInfo | RoomInfo[] | null;
  /** 結帳紀錄（#444）：kind=full 才有包廂費（含延長）；food_only 只補收餐費、room_fee 一律 0。還沒結帳或 migration 未套用時沒有 */
  settlement?: ReportSettlement | ReportSettlement[] | null;
};
export type ReportOrder = MetricOrder & { created_at: string };

/**
 * 讀取 [from, to) 內的訂位（依開始時間）與訂單（依建立時間）。
 * scope：null = 不限分店；陣列 = 只這些分店（空陣列 = 沒有任何分店權限，不查詢）。
 */
export async function fetchReportRows(db: SupabaseClient, scope: string[] | null, from: string, to: string) {
  if (scope !== null && scope.length === 0) return { reservations: [] as ReportReservation[], orders: [] as ReportOrder[] };
  const base = "status,total_price,is_deposit_paid,guest_count,start_time,room:rooms!inner(id,name,branch_id,branch:branches(name))";
  const readReservations = (columns: string) => fetchAll<ReportReservation>((a, b) => {
    let q = db
      .from("reservations")
      .select(columns)
      .gte("start_time", from)
      .lt("start_time", to)
      .order("start_time")
      .range(a, b);
    if (scope) q = q.in("room.branch_id", scope);
    return q as unknown as Page<ReportReservation>;
  });
  // 結帳紀錄表還不存在（migration 未套用）時，退回只讀訂位總價
  const reservations = await readReservations(`${base},settlement:reservation_settlements(room_fee,kind)`).catch((error: Error) => {
    if (/reservation_settlements/.test(error.message)) return readReservations(base);
    throw error;
  });
  const orders = await fetchAll<ReportOrder>((a, b) => {
    let q = db
      .from("orders")
      .select("status,total_amount,paid_at,created_at")
      .gte("created_at", from)
      .lt("created_at", to)
      .order("created_at")
      .range(a, b);
    if (scope) q = q.in("branch_id", scope);
    return q as unknown as Page<ReportOrder>;
  });
  return { reservations, orders };
}

const iso = (s: string) => new Date(s).toISOString();

/** 讀取近 365 天訂位摘要欄位做回頭客與 NASLD 彙總（#600 Phase 0），絕不回傳原始電話或 LINE ID。 */
async function fetchGuestHistoryRows(db: SupabaseClient, scope: string[] | null, from: string, to: string) {
  if (scope !== null && scope.length === 0) return [] as GuestHistoryRow[];
  return fetchAll<GuestHistoryRow>((a, b) => {
    let q = db
      .from("reservations")
      .select("status,phone,line_user_id,start_time,total_price,is_deposit_paid,room:rooms!inner(branch_id)")
      .gte("start_time", from)
      .lte("start_time", to)
      .order("start_time")
      .range(a, b);
    if (scope) q = q.in("room.branch_id", scope);
    return q as unknown as Page<GuestHistoryRow>;
  });
}

/** scope 說明同 fetchReportRows。 */
export async function loadOverview(db: SupabaseClient, scope: string[] | null, now = new Date()) {
  const thisMonth = taipeiMonthRange(now, 0);
  const lastMonth = taipeiMonthRange(now, -1);
  const yearAgo = new Date(now.getTime() - 365 * 86_400_000).toISOString();
  const [{ reservations, orders }, guestHistory] = await Promise.all([
    fetchReportRows(db, scope, lastMonth.from, thisMonth.to),
    fetchGuestHistoryRows(db, scope, yearAgo, now.toISOString()),
  ]);
  const part = (r: { from: string; to: string; label: string }) => ({
    label: r.label,
    ...summarizeBusiness(
      reservations.filter((x) => iso(x.start_time) >= r.from && iso(x.start_time) < r.to),
      orders.filter((x) => iso(x.created_at) >= r.from && iso(x.created_at) < r.to),
      now
    ),
  });
  return {
    this_month: part(thisMonth),
    last_month: part(lastMonth),
    returning_guests: summarizeReturningGuests(guestHistory, now),
  };
}
