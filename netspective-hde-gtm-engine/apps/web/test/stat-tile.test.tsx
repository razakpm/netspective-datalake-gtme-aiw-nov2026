// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { StatTile } from "../src/components/data/stat-tile.js";

afterEach(cleanup);

const items = [
  { label: "Northvale: follow up", href: "/next-best-actions#a1" },
  { label: "Riverbend: send scope", href: "/next-best-actions#a2" },
];

describe("StatTile", () => {
  it("shows the count, the urgent items as links and a link to the destination", () => {
    render(
      <StatTile
        title="Next best actions"
        href="/next-best-actions"
        state={{ state: "ready", count: 7, items, capped: false }}
      />,
    );
    const tile = screen.getByRole("region", { name: "Next best actions" });
    expect(within(tile).getByText("7")).toBeTruthy();
    expect(
      within(tile).getByRole("link", { name: "Northvale: follow up" }).getAttribute("href"),
    ).toBe("/next-best-actions#a1");
    expect(
      within(tile)
        .getByRole("link", { name: /view all next best actions/i })
        .getAttribute("href"),
    ).toBe("/next-best-actions");
  });

  it("shows 200+ when the count is capped", () => {
    render(
      <StatTile
        title="Signals"
        href="/signals"
        state={{ state: "ready", count: 200, items: [], capped: true }}
      />,
    );
    expect(screen.getByText("200+")).toBeTruthy();
  });

  it("says there is nothing waiting for a zero count", () => {
    render(
      <StatTile
        title="Signals"
        href="/signals"
        state={{ state: "ready", count: 0, items: [], capped: false }}
      />,
    );
    expect(screen.getByText("0")).toBeTruthy();
    expect(screen.getByText(/nothing waiting/i)).toBeTruthy();
  });

  it("shows a loading placeholder", () => {
    render(<StatTile title="Signals" href="/signals" state={{ state: "loading" }} />);
    expect(screen.getByRole("status", { name: "Loading" })).toBeTruthy();
  });

  it("shows an error for its own tile only, still linking to the destination", () => {
    render(<StatTile title="Signals" href="/signals" state={{ state: "error" }} />);
    expect(screen.getByRole("alert").textContent).toMatch(/could not load signals/i);
    expect(screen.getByRole("link", { name: /view all signals/i })).toBeTruthy();
  });
});
