// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const q = vi.hoisted(() => ({
  nba: vi.fn(),
  approvalsCampaigns: vi.fn(),
  approvalsClaims: vi.fn(),
  approvalsReplies: vi.fn(),
  approvalsSignals: vi.fn(),
  workshopsThisWeek: vi.fn(),
  capacity: vi.fn(),
  overdue: vi.fn(),
  experimentStatus: vi.fn(),
}));
vi.mock("../src/lib/dashboard-queries.js", () => q);

import { HomeTiles } from "../src/app/home/home-tiles.js";

const ready = (count: number, labels: string[] = []) => ({
  count,
  capped: false,
  items: labels.map((label, i) => ({ label, href: `/x/${i}` })),
});
beforeEach(() => {
  for (const fn of Object.values(q)) fn.mockReset().mockResolvedValue(ready(0));
});
afterEach(cleanup);

describe("home tiles", () => {
  it("shows the count, the urgent items and a link to the destination", async () => {
    q.nba.mockResolvedValue(
      ready(7, ["Northvale: follow up", "Riverbend: send scope", "Lakeshore: review"]),
    );
    render(<HomeTiles permissions={["intent.read"]} />);
    const tile = screen.getByRole("region", { name: "Next best actions" });
    await waitFor(() => expect(within(tile).getByText("7")).toBeTruthy());
    expect(within(tile).getAllByRole("link")).toHaveLength(4);
    expect(
      within(tile)
        .getByRole("link", { name: /view all/i })
        .getAttribute("href"),
    ).toBe("/next-best-actions");
  });

  it("one failing tile shows its own message while the others load", async () => {
    q.approvalsSignals.mockRejectedValue(new Error("boom"));
    q.approvalsClaims.mockResolvedValue(ready(2));
    render(<HomeTiles permissions={["signals.read", "claims.read"]} />);
    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toMatch(/could not load signals to review/i),
    );
    const claims = screen.getByRole("region", { name: "Claim approvals" });
    await waitFor(() => expect(within(claims).getByText("2")).toBeTruthy());
  });

  it("a tile that never answers does not delay the others", async () => {
    q.approvalsSignals.mockReturnValue(new Promise(() => {}));
    q.approvalsClaims.mockResolvedValue(ready(4));
    render(<HomeTiles permissions={["signals.read", "claims.read"]} />);
    const claims = screen.getByRole("region", { name: "Claim approvals" });
    await waitFor(() => expect(within(claims).getByText("4")).toBeTruthy());
    expect(
      within(screen.getByRole("region", { name: "Signals to review" })).getByRole("status", {
        name: "Loading",
      }),
    ).toBeTruthy();
  });

  it("does not render a tile whose right is missing, nor link to a page the person cannot open", async () => {
    render(<HomeTiles permissions={["campaigns.read"]} />);
    await waitFor(() =>
      expect(screen.getByRole("region", { name: "Campaign approvals" })).toBeTruthy(),
    );
    expect(screen.queryByRole("region", { name: "Claim approvals" })).toBeNull();
    for (const link of screen.getAllByRole("link"))
      expect(link.getAttribute("href")).toMatch(/^\/campaigns/);
    expect(q.approvalsClaims).not.toHaveBeenCalled();
  });

  it("overdue reads only the parts the person may read, and links to a page they may open", async () => {
    render(<HomeTiles permissions={["intent.read"]} />);
    await waitFor(() => expect(q.overdue).toHaveBeenCalled());
    expect(q.overdue.mock.calls[0]![3]).toEqual({ scoping: false, actions: true });
    const tile = screen.getByRole("region", { name: "Overdue follow-ups" });
    expect(
      within(tile)
        .getByRole("link", { name: /view all/i })
        .getAttribute("href"),
    ).toBe("/next-best-actions");
  });

  it("tells a person with no tile where to go", () => {
    render(<HomeTiles permissions={["audit.read"]} />);
    expect(screen.getByText(/no dashboard tiles to show/i)).toBeTruthy();
  });
});
