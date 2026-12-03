// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CampaignWorkspace } from "../src/app/campaigns/[id]/campaign-workspace.js";
import { CampaignsView } from "../src/app/campaigns/campaigns-view.js";
import { CatalogueApiError } from "../src/lib/catalogue-http.js";
import { campaign, fakeCampaignsApi } from "./content-fakes.js";

// Feature 009 task T075.
afterEach(cleanup);
describe("the campaign list", () => {
  it("lists with state and kind, and filters", async () => {
    const api = fakeCampaignsApi({ list: vi.fn().mockResolvedValue({ items: [campaign()] }) });
    render(<CampaignsView api={api} permissions={["campaigns.read"]} />);
    expect(
      (await screen.findByRole("link", { name: "Offer 1 first wave" })).getAttribute("href"),
    ).toBe("/campaigns/c1");
    expect(screen.getByText(/Awaiting approval · First time · 2 recipient/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Kind"), { target: { value: "repeat" } });
    await waitFor(() => expect(api.list).toHaveBeenLastCalledWith({ state: "", kind: "repeat" }));
    expect(screen.queryByRole("button", { name: "Create campaign" })).toBeNull();
  });
});
describe("the campaign workspace", () => {
  it("shows each reason, what would change it, the excluded rule and date, the preview and header names", async () => {
    render(
      <CampaignWorkspace
        id="c1"
        api={fakeCampaignsApi()}
        permissions={["campaigns.read"]}
        userId="u9"
      />,
    );
    expect(await screen.findByText("Their recorded buyer role is Integration lead.")).toBeTruthy();
    expect(screen.getByText("What would change it")).toBeTruthy();
    expect(screen.getByText(/contradicting: s9/)).toBeTruthy();
    expect(screen.getByText(/Unsubscribed \(since 2026-12-01\)/)).toBeTruthy();
    expect(screen.getByText(/Headers: List-Unsubscribe, List-Unsubscribe-Post/)).toBeTruthy();
    expect(screen.getByText("First campaign for this offer and ICP")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Queue for sending" })).toBeNull();
  });
  it("shows the send panel to holders of campaigns.send, with the sending-off notice and a plain refusal", async () => {
    const api = fakeCampaignsApi({
      get: vi.fn().mockResolvedValue(campaign({ state: "approved", notices: ["sending_off"] })),
      send: vi.fn().mockRejectedValue(new CatalogueApiError(409, ["approval_required"])),
    });
    render(
      <CampaignWorkspace
        id="c1"
        api={api}
        permissions={["campaigns.read", "campaigns.send"]}
        userId="u9"
      />,
    );
    fireEvent.click(await screen.findByRole("button", { name: "Queue for sending" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/need an approval record/);
    expect(screen.getAllByText(/Sending is switched off/).length).toBeGreaterThan(0);
  });
});
