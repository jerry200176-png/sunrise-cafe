import type { NextRequest } from "next/server";
import { requirePermission } from "@/lib/admin-api-auth";
import { waitlistRetired } from "@/lib/waitlist";

export async function GET(request: NextRequest) {
  const denied = await requirePermission(request, "reservations:read");
  return denied ?? waitlistRetired();
}
