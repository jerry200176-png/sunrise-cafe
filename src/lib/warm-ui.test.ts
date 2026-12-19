import { describe, expect, it } from "vitest";
import { RESERVATION_LEGEND, clampQuantity, lineAmount, reservationStatusLook, ticketTotals, type TicketLine } from "./warm-ui";

const line = (id: string, qty: number, unitPrice: number, extra = 0): TicketLine =>
  ({ id, name: id, qty, unitPrice, options: extra ? [{ id: "x", name: "加料", price: extra }] : [], note: "", served: false });

describe("clampQuantity", () => {
  it("keeps 1–99 whole numbers", () => {
    expect(clampQuantity(0)).toBe(1);
    expect(clampQuantity(-3)).toBe(1);
    expect(clampQuantity(2.6)).toBe(3);
    expect(clampQuantity(150)).toBe(99);
    expect(clampQuantity(Number.NaN)).toBe(1);
  });
});

describe("ticketTotals", () => {
  it("row amounts add up to the food total and the due amount", () => {
    const lines = [line("a", 2, 150), line("b", 1, 160, 20), line("c", 3, 120)];
    expect(lineAmount(lines[1])).toBe(180);
    const t = ticketTotals(lines, 600, 300);
    expect(t.rows.map((r) => r.amount)).toEqual([300, 180, 360]);
    expect(t.rows.reduce((s, r) => s + r.amount, 0)).toBe(t.food);
    expect(t.due).toBe(600 + 840 - 300);
  });
});

describe("reservationStatusLook", () => {
  it("gives every legend status a word and a shape, so colour is never the only signal", () => {
    for (const { status, depositPaid } of RESERVATION_LEGEND) {
      const look = reservationStatusLook(status, depositPaid);
      expect(look.label).not.toBe("");
      expect(["hollow", "filled", "check", "cross"]).toContain(look.shape);
    }
    const shapes = RESERVATION_LEGEND.map(({ status, depositPaid }) => reservationStatusLook(status, depositPaid));
    expect(new Set(shapes.map((s) => s.label)).size).toBe(shapes.length);
  });
  it("maps the existing reservation states to the existing words", () => {
    expect(reservationStatusLook("pending", false).label).toBe("待確認");
    expect(reservationStatusLook("confirmed", true).label).toBe("已付訂金");
    expect(reservationStatusLook("confirmed", false).label).toBe("已確認");
    expect(reservationStatusLook("checked_in", false)).toMatchObject({ label: "已到店", shape: "filled", tone: "go" });
    expect(reservationStatusLook("cancelled", false).shape).toBe("cross");
    expect(reservationStatusLook("no_show", false).label).toBe("沒來");
  });
});
