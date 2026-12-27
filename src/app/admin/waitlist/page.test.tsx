import { expect, it, vi } from "vitest";
import { redirect } from "next/navigation";
import AdminWaitlistPage from "./page";

vi.mock("next/navigation", () => ({ redirect: vi.fn(() => { throw Error("redirect"); }) }));

it("takes an old staff bookmark back to today's work without exposing a customer list", () => {
  expect(() => AdminWaitlistPage()).toThrow("redirect");
  expect(redirect).toHaveBeenCalledWith("/admin/today");
});
