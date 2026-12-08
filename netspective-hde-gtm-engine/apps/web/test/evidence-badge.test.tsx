// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { EvidenceBadge } from "../src/components/evidence/evidence-badge.js";

afterEach(cleanup);

describe("EvidenceBadge", () => {
  it.each([
    ["buyer_confirmed", "Buyer-confirmed", "evidence-confirmed"],
    ["observed", "Observed", "evidence-observed"],
    ["ai_hypothesis", "AI hypothesis", "evidence-ai"],
  ])("shows %s as %s in words with its own pattern class", (status, label, cls) => {
    render(<EvidenceBadge status={status} />);
    const badge = screen.getByLabelText(`Evidence status: ${label}`);
    expect(badge.textContent).toContain(label);
    expect(badge.className).toContain(cls);
    expect(badge.querySelector("svg")).toBeTruthy();
  });

  it("shows a contradictory status as Unconfirmed: contradicted, never AI hypothesis", () => {
    render(<EvidenceBadge status="contradictory" />);
    const badge = screen.getByLabelText("Evidence status: Unconfirmed, contradicted");
    expect(badge.textContent).toContain("Unconfirmed");
    expect(badge.textContent).toContain("contradicted");
    expect(badge.textContent).not.toContain("AI hypothesis");
    expect(badge.className).toContain("evidence-unconfirmed");
  });

  it.each([
    ["derived_interpretation", "derived interpretation"],
    ["unverified_assumption", "unverified assumption"],
    [null, "no status stored"],
    [undefined, "no status stored"],
  ])("shows %s as Unconfirmed with the qualifier %s", (status, qualifier) => {
    render(<EvidenceBadge status={status as string | null | undefined} />);
    const badge = screen.getByLabelText(`Evidence status: Unconfirmed, ${qualifier}`);
    expect(badge.textContent).not.toContain("AI hypothesis");
  });

  it("renders exactly one badge per value", () => {
    const { container } = render(<EvidenceBadge status="observed" />);
    expect(container.querySelectorAll("[data-evidence-badge]")).toHaveLength(1);
  });

  it("accepts a display from another vocabulary", () => {
    render(
      <EvidenceBadge display={{ label: "Unconfirmed", qualifier: "unverified assumption" }} />,
    );
    expect(
      screen.getByLabelText("Evidence status: Unconfirmed, unverified assumption"),
    ).toBeTruthy();
  });

  it("has a title naming the status", () => {
    render(<EvidenceBadge status="ai_hypothesis" />);
    expect(screen.getByLabelText("Evidence status: AI hypothesis").getAttribute("title")).toBe(
      "Evidence status: AI hypothesis",
    );
  });

  it("is a focusable button when it opens a drill-down", () => {
    render(<EvidenceBadge status="observed" onOpen={() => {}} />);
    const button = screen.getByRole("button", { name: "Evidence status: Observed" });
    expect(button.getAttribute("type")).toBe("button");
  });

  it("is not focusable when there is nothing to open", () => {
    render(<EvidenceBadge status="observed" />);
    expect(screen.queryByRole("button")).toBeNull();
  });
});
