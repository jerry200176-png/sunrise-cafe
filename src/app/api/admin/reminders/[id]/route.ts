import { NextRequest, NextResponse } from "next/server";
import { requireAdminApiAuth, getAdminContext } from "@/lib/admin-api-auth";
import { assertReservationMessageSendAllowed } from "@/lib/reservation-access";
import { updateReservationAdmin, isAdminConfigured, fetchReservationBranchId } from "@/lib/supabase-admin";

/** PATCH: 標記該筆訂位已發送明日提醒（is_notified = true）。只限能對這家分店發訊息的人（#599）。 */
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const denied = await requireAdminApiAuth(request);
  if (denied) return denied;
  if (!isAdminConfigured()) {
    return NextResponse.json(
      { error: "後端未設定 SUPABASE_SERVICE_ROLE_KEY" },
      { status: 503 }
    );
  }
  const { id } = await params;
  if (!id) {
    return NextResponse.json({ error: "缺少 id" }, { status: 400 });
  }
  const branchId = await fetchReservationBranchId(id);
  if (!branchId) {
    return NextResponse.json({ error: "找不到訂位或分店" }, { status: 404 });
  }
  const rbacDenied = assertReservationMessageSendAllowed(await getAdminContext(request), branchId);
  if (rbacDenied) {
    return NextResponse.json({ error: rbacDenied }, { status: 403 });
  }
  try {
    await updateReservationAdmin(id, { is_notified: true });
    return NextResponse.json({ ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : "無法更新";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
