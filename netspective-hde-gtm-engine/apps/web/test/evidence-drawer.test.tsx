// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EvidenceDrawer } from "../src/components/evidence/evidence-drawer.js";
import { CatalogueApiError } from "../src/lib/catalogue-http.js";
import type { Get } from "../src/lib/evidence-resolvers.js";

afterEach(cleanup);

const routes: Record<string, unknown> = {
  "/signals/s1": {
    observation: "New IG release",
    evidenceStatus: "observed",
    source: { name: "IG site" },
    observedAt: "2026-11-01",
  },
  "/signals/s2": {
    observation: "Press release disagrees",
    evidenceStatus: "contradictory",
    source: { name: "News" },
    observedAt: "2026-11-03",
  },
};
const get = (async (path: string) => {
  if (path in routes) return routes[path];
  throw new CatalogueApiError(404, []);
}) as Get;

const refs = [
  { kind: "signal", id: "s1", role: "supporting" as const },
  { kind: "signal", id: "s2", role: "contradicting" as const },
  { kind: "signal", id: "purged", role: "supporting" as const },
];

describe("EvidenceDrawer", () => {
  it("opens from the badge with the keyboard and lists supporting and contradicting records", async () => {
    const user = userEvent.setup();
    render(
      <EvidenceDrawer
        status="ai_hypothesis"
        valueLabel="Onboarding is slow"
        refs={refs}
        permissions={["signals.read"]}
        get={get}
      />,
    );
    const badge = screen.getByRole("button", { name: "Evidence status: AI hypothesis" });
    badge.focus();
    await user.keyboard("{Enter}");
    const dialog = await screen.findByRole("dialog", { name: /Evidence for Onboarding is slow/ });
    const supporting = await within(dialog).findByRole("group", { name: "Supporting evidence" });
    await waitFor(() => expect(within(supporting).getByText("New IG release")).toBeTruthy());
    expect(within(supporting).getByText(/IG site/)).toBeTruthy();
    expect(within(supporting).getByText(/2026-11-01/)).toBeTruthy();
    const contradicting = within(dialog).getByRole("group", { name: "Contradicting evidence" });
    expect(within(contradicting).getByText("Press release disagrees")).toBeTruthy();
    expect(
      within(contradicting).getByLabelText("Evidence status: Unconfirmed, contradicted"),
    ).toBeTruthy();
  });

  it("shows no longer available for a record that does not resolve", async () => {
    const user = userEvent.setup();
    render(
      <EvidenceDrawer status="observed" valueLabel="v" refs={refs} permissions={[]} get={get} />,
    );
    await user.click(screen.getByRole("button", { name: /Evidence status/ }));
    expect(await screen.findByText(/purged: no longer available/)).toBeTruthy();
  });

  it("closes on Escape and returns focus to the trigger", async () => {
    const user = userEvent.setup();
    render(
      <EvidenceDrawer status="observed" valueLabel="v" refs={refs} permissions={[]} get={get} />,
    );
    const badge = screen.getByRole("button", { name: /Evidence status/ });
    await user.click(badge);
    await screen.findByRole("dialog");
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(badge);
  });

  it("states the weakest status among the records it explains", async () => {
    const user = userEvent.setup();
    render(
      <EvidenceDrawer
        status="observed"
        valueLabel="v"
        refs={refs.slice(0, 2)}
        permissions={[]}
        get={get}
      />,
    );
    await user.click(screen.getByRole("button", { name: /Evidence status/ }));
    expect(await screen.findByText(/Weakest evidence: Unconfirmed, contradicted/)).toBeTruthy();
  });

  it("says so when there is no evidence to show, and resolves nothing", async () => {
    const user = userEvent.setup();
    const spy = vi.fn(get);
    render(
      <EvidenceDrawer status={null} valueLabel="v" refs={[]} permissions={[]} get={spy as Get} />,
    );
    await user.click(screen.getByRole("button", { name: /Evidence status/ }));
    expect(await screen.findByText(/no evidence is recorded/i)).toBeTruthy();
    expect(spy).not.toHaveBeenCalled();
  });
});
