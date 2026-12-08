// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { HeldNotice } from "../src/components/shell/HeldNotice.js";
import { SafeText } from "../src/components/shell/SafeText.js";

describe("SafeText", () => {
  it("shows markup as text and creates no element from it", () => {
    const { container } = render(<SafeText text={'<img src=x onerror="alert(1)"><b>bold</b>'} />);
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("b")).toBeNull();
    expect(container.textContent).toBe('<img src=x onerror="alert(1)"><b>bold</b>');
  });
});

describe("HeldNotice", () => {
  it("says the content is held and renders nothing of it", () => {
    const { container } = render(<HeldNotice />);
    expect(screen.getByText("Content held for review")).toBeTruthy();
    expect(container.textContent).toBe("Content held for review");
  });
});
