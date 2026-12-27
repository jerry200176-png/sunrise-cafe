import { describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";
import { GET } from "@/app/api/admin/waitlist/route";
import { DELETE, PATCH } from "@/app/api/admin/waitlist/[id]/route";
import { requirePermission } from "@/lib/admin-api-auth";

vi.mock("@/lib/admin-api-auth", () => ({ requirePermission: vi.fn() }));
vi.mock("@supabase/supabase-js", () => ({ createClient: vi.fn(() => { throw Error("unexpected DB"); }) }));

describe("retired staff operations (#685)", () => {
  it.each([
    ["GET", GET, "reservations:read"],
    ["PATCH", PATCH, "reservations:write"],
    ["DELETE", DELETE, "reservations:write"],
  ] as const)("%s keeps the permission check and never reads the entry", async (method, handler, permission) => {
    const req = new NextRequest("https://example.org/api/admin/waitlist/example", { method });
    const denied = NextResponse.json({ error: "forbidden" }, { status: 403 });
    vi.mocked(requirePermission).mockResolvedValueOnce(denied).mockResolvedValueOnce(null);
    expect(await handler(req)).toBe(denied);
    expect(requirePermission).toHaveBeenLastCalledWith(req, permission);
    expect((await handler(req)).status).toBe(410);
    expect(req.bodyUsed).toBe(false);
  });
});
