// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EngagementPanel } from "../src/app/accounts/[id]/workspace/engagement-panel.js";
import { CatalogueApiError } from "../src/lib/catalogue-http.js";
import { fakeEngagementApi } from "./replies-fakes.js";

// Feature 010 task T054.
afterEach(cleanup);
describe("the engagement panel", () => {
  it("lists newest first with category, strength and the weights version, marking opens unreliable", async () => {
    const api = fakeEngagementApi();
    render(<EngagementPanel accountId="acc-northvale" api={api} />);
    const items = await screen.findAllByRole("listitem");
    expect(items[0]!.textContent).toMatch(
      /2026-12-03 · replied · First-party digital engagement · strength 80$/,
    );
    expect(items[1]!.textContent).toMatch(/opened .* strength 2 · unreliable/);
    expect(screen.getByText("Weights: engagement-weights-1")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Kind of engagement"), {
      target: { value: "human_confirmed_discovery" },
    });
    await waitFor(() =>
      expect(api.accountHistory).toHaveBeenLastCalledWith("acc-northvale", {
        category: "human_confirmed_discovery",
      }),
    );
  });
  it("shows empty and error states", async () => {
    render(
      <EngagementPanel
        accountId="a"
        api={fakeEngagementApi({
          accountHistory: vi
            .fn()
            .mockResolvedValue({ items: [], weightsVersion: "engagement-weights-1" }),
        })}
      />,
    );
    expect(await screen.findByText("No engagement recorded.")).toBeTruthy();
    cleanup();
    render(
      <EngagementPanel
        accountId="a"
        api={fakeEngagementApi({
          accountHistory: vi.fn().mockRejectedValue(new CatalogueApiError(403, [])),
        })}
      />,
    );
    expect((await screen.findByRole("alert")).textContent).toMatch(/permission/);
  });
});
