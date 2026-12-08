// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { HypothesisLabel } from "../src/components/evidence/hypothesis-label.js";

afterEach(cleanup);

describe("HypothesisLabel", () => {
  it("labels a hypothesis with its source and review time", () => {
    render(<HypothesisLabel status="hypothesis" source="GTM plan" reviewedAt="2026-11-30" />);
    expect(screen.getByText("hypothesis")).toBeTruthy();
    expect(screen.getByText(/Source: GTM plan, reviewed 2026-11-30/)).toBeTruthy();
  });
  it.each(["measured", "replaced"] as const)("labels a %s value", (status) => {
    render(<HypothesisLabel status={status} source="Q3 actuals" reviewedAt="2026-12-01" />);
    expect(screen.getByText(status)).toBeTruthy();
  });
  it("says when the source or review time is not recorded", () => {
    render(<HypothesisLabel status="hypothesis" />);
    expect(screen.getByText(/Source: not recorded, not yet reviewed/)).toBeTruthy();
  });
  it("shows to be provided when there is no value", () => {
    render(<HypothesisLabel status="hypothesis" provided={false} />);
    expect(screen.getByText("to be provided")).toBeTruthy();
  });
  it("has an accessible name carrying the status in words", () => {
    render(<HypothesisLabel status="replaced" source="s" reviewedAt="d" />);
    expect(screen.getByLabelText("Target status: replaced")).toBeTruthy();
  });
});
