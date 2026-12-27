// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { LocaleProvider } from "@/lib/i18n/LocaleContext";
import Root from "./page";
import Confirm from "./confirm/page";
import Success from "./success/page";

const pending = "sunrise.waitlist.pending.v1";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.history.replaceState({}, "", "/");
  sessionStorage.clear();
  localStorage.clear();
});

describe("retired guest links (#685)", () => {
  it.each([["", Root], ["/confirm", Confirm], ["/success", Success]] as const)(
    "clears stale data and opens only the booking link at /book/waitlist%s", (path, Page) => {
      const url = "/book/waitlist" + path;
      window.history.replaceState({ keep: true }, "", url + "?token=old-token#fragment");
      sessionStorage.setItem(pending, "stale");
      sessionStorage.setItem("active-booking", "keep");
      vi.stubGlobal("fetch", vi.fn());
      const { container } = render(<LocaleProvider><Page /></LocaleProvider>);
      expect(window.location.href).toBe(window.location.origin + url);
      expect(window.history.state).toEqual({ keep: true });
      expect(sessionStorage.getItem(pending)).toBeNull();
      expect(sessionStorage.getItem("active-booking")).toBe("keep");
      expect(container.querySelector("form, input")).toBeNull();
      expect(screen.getByRole("link", { name: "回到訂位" }).getAttribute("href")).toBe("/book");
      expect(globalThis.fetch).not.toHaveBeenCalled();
    }
  );

  it("strips the old URL even when storage is blocked", () => {
    window.history.replaceState({}, "", "/book/waitlist/confirm?token=old-token");
    vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => { throw Error("blocked"); });
    render(<LocaleProvider><Confirm /></LocaleProvider>);
    expect(window.location.search).toBe("");
    expect(screen.getByRole("link").getAttribute("href")).toBe("/book");
  });
});
