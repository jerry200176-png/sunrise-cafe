/** @vitest-environment jsdom */
import { afterEach, expect, it, vi } from "vitest";
import { act } from "@testing-library/react";
import { hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import FloorConsolePage from "./page";

vi.mock("next/navigation", () => ({ usePathname: () => "/admin/floor" }));

let root: Root | undefined;
afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("shows Taipei time only after hydration, even across midnight, without changing polling", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-15T13:45:00Z"));
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  const fetcher = vi.fn(async (url: string) => {
    if (url === "/api/branches") return Response.json([{ id: "b1", name: "測試店" }]);
    if (url === "/api/admin/me") return Response.json({ branch_ids: ["b1"] });
    if (url === "/api/admin/floor?branchId=b1") return Response.json({
      date: "2026-12-16", generated_at: new Date().toISOString(), rooms: [], reservations: [], orders: [],
    });
    throw new Error("unexpected request");
  });
  vi.stubGlobal("fetch", fetcher);
  const container = document.createElement("div");
  const html = renderToString(<FloorConsolePage />);
  container.innerHTML = html;

  vi.setSystemTime(new Date("2026-12-15T15:59:55Z"));
  const error = vi.fn();
  await act(async () => {
    root = hydrateRoot(container, <FloorConsolePage />, { onRecoverableError: error });
  });
  expect(error).not.toHaveBeenCalled();
  expect(html).toContain("現在 --:--");
  expect(html).not.toContain("21:45");
  expect(container.textContent).toContain("現在 23:59");
  const floorReads = () => fetcher.mock.calls.filter(([url]) => url.startsWith("/api/admin/floor?"));
  expect(floorReads()).toHaveLength(1);
  await act(async () => { await vi.advanceTimersByTimeAsync(15_000); });
  expect(container.textContent).toContain("現在 00:00");
  expect(floorReads()).toHaveLength(1);
  await act(async () => { await vi.advanceTimersByTimeAsync(15_000); });
  expect(floorReads()).toHaveLength(2);
  act(() => root?.unmount());
  root = undefined;
  await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
  expect(floorReads()).toHaveLength(2);
});
