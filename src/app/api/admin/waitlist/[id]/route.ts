import type { NextRequest } from "next/server";
import { requirePermission } from "@/lib/admin-api-auth";
import { waitlistRetired } from "@/lib/waitlist";

export async function PATCH(request: NextRequest) {
  const denied = await requirePermission(request, "reservations:write");
  return denied ?? waitlistRetired();
}

export const DELETE = PATCH;
