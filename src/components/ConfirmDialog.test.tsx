// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ConfirmDialog } from "./ConfirmDialog";

// 2026-12-20：改樣式時少一個空格，確認按鈕變成白字白底、看不見。
describe("ConfirmDialog confirm button stays visible", () => {
  it.each([["danger", "bg-brick"], ["default", "bg-caramel-deep"]] as const)("%s has its own colour", (variant, colour) => {
    render(<ConfirmDialog open title="t" message="m" variant={variant} onConfirm={() => {}} onCancel={() => {}} />);
    expect([...screen.getByRole("button", { name: "確認" }).classList]).toEqual(expect.arrayContaining([colour, "text-white"]));
  });
});
