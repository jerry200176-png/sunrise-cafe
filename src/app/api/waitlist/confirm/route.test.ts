import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { GET, POST } from "./route";

vi.mock("@supabase/supabase-js", () => ({ createClient: vi.fn(() => { throw Error("unexpected DB"); }) }));

describe("obsolete waitlist clients (#685)", () => {
  it.each([["GET", GET], ["POST", POST]] as const)("%s never reads, reflects or retries a retired request", async (method, handler) => {
    const req = new NextRequest("https://example.org/api/waitlist/confirm/?token=old-token", {
      method, body: method === "POST" ? "invalid-body" : undefined,
    });
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("unexpected network"));
    try {
      for (let attempt = 0; attempt < 2; attempt++) {
        const response = await handler(req);
        expect(response.status).toBe(410);
        expect(response.headers.get("cache-control")).toContain("no-store");
        expect(response.headers.get("referrer-policy")).toBe("no-referrer");
        expect(response.headers.get("x-robots-tag")).toContain("noindex");
        expect(await response.json()).toEqual({ error: "候補服務已停止，請回到訂位頁重新選擇時段。" });
        expect(req.bodyUsed).toBe(false);
      }
      expect(createClient).not.toHaveBeenCalled();
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      fetchSpy.mockRestore();
    }
  });
});
