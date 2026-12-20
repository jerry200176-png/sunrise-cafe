// @vitest-environment jsdom
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { DetailDrawer } from "./DetailDrawer";
import { ItemCardGrid, cardLabel } from "./ItemCardGrid";
import { StatusLegend } from "./StatusLegend";

describe("ItemCardGrid", () => {
  it("sold-out cards cannot be picked; others can", async () => {
    const onPick = vi.fn();
    render(<ItemCardGrid onPick={onPick} items={[
      { id: "a", name: "拿鐵", price: 150, categoryId: "c", ordered: 2 },
      { id: "b", name: "生吐司", price: 90, categoryId: "c", soldOut: true },
    ]} />);
    const soldOut = screen.getByRole("button", { name: "生吐司 NT$ 90，賣完了" });
    expect(soldOut).toHaveProperty("disabled", true);
    await userEvent.click(soldOut);
    await userEvent.click(screen.getByRole("button", { name: "拿鐵 NT$ 150，已點 2 份" }));
    expect(onPick).toHaveBeenCalledTimes(1);
    expect(onPick.mock.calls[0][0].id).toBe("a");
  });
  it("reads name, price, count and stock out loud", () => {
    expect(cardLabel({ id: "x", name: "布朗尼", price: 120, categoryId: "c", ordered: 1, left: 2 })).toBe("布朗尼 NT$ 120，已點 1 份，剩 2 份");
    expect(cardLabel({ id: "y", name: "拿鐵", price: 150, categoryId: "c", choices: true })).toBe("拿鐵 NT$ 150，可選口味");
  });
});

describe("DetailDrawer", () => {
  const item = { name: "拿鐵", price: 150, options: [{ id: "oat", name: "燕麥奶", price: 20 }] };
  it("± stays within 1–99, options add to the subtotal, and submit sends the choice", async () => {
    const onSubmit = vi.fn();
    render(<DetailDrawer mode="add" item={item} onSubmit={onSubmit} onClose={() => {}} />);
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByRole("button", { name: "少一份" })).toHaveProperty("disabled", true);
    await userEvent.click(within(dialog).getByRole("button", { name: "多一份" }));
    await userEvent.click(within(dialog).getByRole("switch", { name: /燕麥奶/ }));
    expect(within(dialog).getByRole("switch", { name: /燕麥奶/ }).getAttribute("aria-checked")).toBe("true");
    expect(dialog.textContent).toContain("NT$ 340");
    await userEvent.type(within(dialog).getByRole("textbox"), "  少冰 ");
    await userEvent.click(within(dialog).getByRole("button", { name: "加入 2 份" }));
    expect(onSubmit).toHaveBeenCalledWith({ qty: 2, optionIds: ["oat"], note: "少冰" });
  });
  it("edit mode starts from the line and can remove it", async () => {
    const onRemove = vi.fn();
    render(<DetailDrawer mode="edit" item={item} initial={{ qty: 99, optionIds: [], note: "" }} onSubmit={() => {}} onRemove={onRemove} onClose={() => {}} />);
    expect(screen.getByRole("button", { name: "多一份" })).toHaveProperty("disabled", true);
    await userEvent.click(screen.getByRole("button", { name: "刪掉這項" }));
    expect(onRemove).toHaveBeenCalled();
  });
});

describe("StatusLegend", () => {
  it("shows every status as a word next to its shape", () => {
    render(<StatusLegend />);
    const items = within(screen.getByRole("list", { name: "訂位狀態圖例" })).getAllByRole("listitem");
    expect(items.map((li) => li.textContent)).toEqual(["待確認", "已付訂金", "已到店", "已完成", "已取消"]);
    for (const li of items) expect(li.querySelector("[aria-hidden]")).not.toBeNull();
  });
});

describe("DetailDrawer keyboard", () => {
  const item = { name: "拿鐵", price: 150, imageUrl: "https://example.supabase.co/latte.jpg", options: [{ id: "oat", name: "燕麥奶", price: 20 }] };
  function Harness({ onClose = () => {} }: { onClose?: () => void }) {
    const [open, setOpen] = useState(false);
    return <>
      <button type="button" onClick={() => setOpen(true)}>拿鐵卡片</button>
      <button type="button">外面的按鈕</button>
      {open && <DetailDrawer mode="add" item={item} onSubmit={() => {}} onClose={() => { onClose(); setOpen(false); }} />}
    </>;
  }

  it("keeps Tab inside the drawer and returns focus to the card that opened it", async () => {
    render(<Harness />);
    await userEvent.click(screen.getByRole("button", { name: "拿鐵卡片" }));
    const dialog = screen.getByRole("dialog");
    for (let i = 0; i < 15; i++) {
      await userEvent.tab();
      expect(dialog.contains(document.activeElement)).toBe(true);
    }
    for (let i = 0; i < 15; i++) {
      await userEvent.tab({ shift: true });
      expect(dialog.contains(document.activeElement)).toBe(true);
    }
    await userEvent.click(within(dialog).getByRole("button", { name: "取消" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "拿鐵卡片" }));
  });

  it("Escape on the enlarged photo closes only the photo; the drawer keeps qty", async () => {
    const onClose = vi.fn();
    render(<Harness onClose={onClose} />);
    await userEvent.click(screen.getByRole("button", { name: "拿鐵卡片" }));
    await userEvent.click(screen.getByRole("button", { name: "多一份" }));
    await userEvent.click(screen.getByRole("button", { name: "放大拿鐵圖片" }));
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "關閉大圖" }));
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("button", { name: "關閉大圖" })).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "加入 2 份" })).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "放大拿鐵圖片" })));
    await userEvent.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
