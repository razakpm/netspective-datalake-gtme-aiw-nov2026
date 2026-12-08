// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ExtractsPanel } from "../src/app/replies/[id]/extracts-panel.js";
import type { Extract, RepliesApi } from "../src/lib/replies-api.js";

afterEach(cleanup);
const extract = (over: Partial<Extract>): Extract => ({
  id: "x1",
  kind: "buyer_statement",
  text: "The pilot failed on our data",
  quote: "failed on our data",
  status: "suggested",
  confirmedText: null,
  signalId: null,
  decidedBy: null,
  decidedAt: null,
  ...over,
});

describe("reply extracts carry an evidence badge (feature 013)", () => {
  it("labels a suggested extract AI hypothesis and a confirmed one Buyer-confirmed", () => {
    render(
      <ExtractsPanel
        extracts={[extract({}), extract({ id: "x2", status: "confirmed" })]}
        canDecide={false}
        api={{} as RepliesApi}
        onChange={vi.fn()}
      />,
    );
    expect(screen.getAllByLabelText("Evidence status: AI hypothesis")).toHaveLength(1);
    expect(screen.getAllByLabelText("Evidence status: Buyer-confirmed")).toHaveLength(1);
  });
  it("shows no badge on a rejected extract", () => {
    render(
      <ExtractsPanel
        extracts={[extract({ status: "rejected" })]}
        canDecide={false}
        api={{} as RepliesApi}
        onChange={vi.fn()}
      />,
    );
    expect(screen.queryByLabelText(/Evidence status/)).toBeNull();
  });
});
