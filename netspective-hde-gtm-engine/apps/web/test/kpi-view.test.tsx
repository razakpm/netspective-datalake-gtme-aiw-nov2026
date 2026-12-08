// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { KpiView } from "../src/app/analytics/kpi-view.js";
import { CatalogueApiError } from "../src/lib/catalogue-http.js";
import { FILTERS, FUNNELS, KPIS, fakePipelineApi } from "./pipeline-fakes.js";

// Feature 012 task T055.
afterEach(cleanup);
const READER = ["analytics.read"];
const MANAGER = ["analytics.read", "analytics.targets.manage"];

describe("the KPI view", () => {
  it("echoes the filters and the computed-at time with the figures", async () => {
    render(<KpiView permissions={READER} api={fakePipelineApi()} initial={FILTERS} />);
    expect(
      (
        await screen.findByText(
          /Showing 2026-12-01 to 2026-12-31 · ICP all · offer all · computed 2026-12-05 09:00/,
        )
      ).textContent,
    ).toBeTruthy();
    expect(screen.getByRole("region", { name: "Offer 1 funnel" })).toBeTruthy();
    expect(screen.getByRole("region", { name: "ICP and acquisition" })).toBeTruthy();
  });
  it("shows each step with its conversion and the source target beside it, labelled hypothesis, or 'to be provided'", async () => {
    render(<KpiView permissions={READER} api={fakePipelineApi()} initial={FILTERS} />);
    const funnel = await screen.findByRole("region", { name: "Offer 1 funnel" });
    const held = within(funnel).getByText("Offer 1: Held").closest("li")!;
    expect(held.textContent).toMatch(/Offer 1: Held: 3/);
    expect(held.textContent).toMatch(
      /booked to held: 75% · target 70%\s*hypothesis\s*Source: .+, reviewed 2026-12-04/,
    );
    const requested = within(funnel).getByText("Offer 1: Requested").closest("li")!;
    expect(requested.textContent).toMatch(/target:\s*to be provided/);
  });
  it("shows 'no data' and 'not applicable' instead of a number", async () => {
    render(<KpiView permissions={READER} api={fakePipelineApi()} initial={FILTERS} />);
    const scoping = (await screen.findByText("Offer 1: Scoping")).closest("li")!;
    expect(scoping.textContent).toMatch(/Offer 1: Scoping: no data/);
    expect(scoping.textContent).toMatch(/held to scoping: not applicable/);
  });
  it("reloads when a filter changes and offers CSV links with the same filters", async () => {
    const api = fakePipelineApi();
    render(<KpiView permissions={READER} api={api} initial={FILTERS} />);
    await screen.findByRole("region", { name: "Offer 1 funnel" });
    fireEvent.change(screen.getByLabelText("ICP"), { target: { value: "icp_2" } });
    fireEvent.change(screen.getByLabelText("Offer"), { target: { value: "offer_6" } });
    await waitFor(() =>
      expect(api.getOfferFunnels).toHaveBeenLastCalledWith({
        ...FILTERS,
        icp: "icp_2",
        offer: "offer_6",
      }),
    );
    expect(api.getKpis).toHaveBeenLastCalledWith({ ...FILTERS, icp: "icp_2", offer: "offer_6" });
    expect(screen.getByRole("link", { name: "Export KPIs as CSV" }).getAttribute("href")).toBe(
      "/api/v1/analytics/kpis?from=2026-12-01&to=2026-12-31&icp=icp_2&offer=offer_6&format=csv",
    );
    expect(
      screen.getByRole("link", { name: "Export funnels as CSV" }).getAttribute("href"),
    ).toContain("/analytics/offers");
  });
  it("refreshes on request and reloads the figures", async () => {
    const api = fakePipelineApi();
    render(<KpiView permissions={READER} api={api} initial={FILTERS} />);
    fireEvent.click(await screen.findByRole("button", { name: "Refresh" }));
    await waitFor(() => expect(api.refreshAnalytics).toHaveBeenCalled());
    await waitFor(() =>
      expect(vi.mocked(api.getOfferFunnels).mock.calls.length).toBeGreaterThan(1),
    );
  });
  it("lets only a target manager update a target, and says the earlier value is kept", async () => {
    const api = fakePipelineApi();
    render(<KpiView permissions={READER} api={api} initial={FILTERS} />);
    await screen.findByRole("region", { name: "Offer 1 funnel" });
    expect(screen.queryByRole("region", { name: "Update a target" })).toBeNull();
    cleanup();
    render(<KpiView permissions={MANAGER} api={api} initial={FILTERS} />);
    await screen.findByRole("region", { name: "Update a target" });
    const save = () => screen.getByRole("button", { name: "Save target" }) as HTMLButtonElement;
    expect(save().disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Value"), { target: { value: "75" } });
    fireEvent.change(screen.getByLabelText("Source"), { target: { value: "first cohort" } });
    fireEvent.click(save());
    await waitFor(() =>
      expect(api.updateTarget).toHaveBeenCalledWith("offer1.booked_to_held", {
        value: 75,
        status: "measured",
        source: "first cohort",
      }),
    );
    expect((await screen.findByRole("status")).textContent).toMatch(
      /version 2\. The earlier value is kept/,
    );
  });
  it("shows the buyer-confirmed value only when the API returned it", async () => {
    render(<KpiView permissions={READER} api={fakePipelineApi()} initial={FILTERS} />);
    expect(
      (await screen.findByText("Buyer-confirmed value (USD)")).closest("li")?.textContent,
    ).toMatch(/: 4500000/);
    cleanup();
    const without = {
      ...KPIS,
      groups: { icp_acquisition: KPIS.groups["icp_acquisition"]!, pipeline: [] },
    };
    render(
      <KpiView
        permissions={READER}
        api={fakePipelineApi({ getKpis: vi.fn().mockResolvedValue(without) })}
        initial={FILTERS}
      />,
    );
    await screen.findByRole("region", { name: "ICP and acquisition" });
    expect(document.body.textContent).not.toMatch(/4500000|Buyer-confirmed value/);
  });
  it("shows a plain message for a refusal such as a bad period", async () => {
    render(
      <KpiView
        permissions={READER}
        api={fakePipelineApi({
          getOfferFunnels: vi
            .fn()
            .mockRejectedValue(new CatalogueApiError(422, ["invalid_period"])),
        })}
        initial={FILTERS}
      />,
    );
    expect((await screen.findByRole("alert")).textContent).toMatch(/period/);
    expect(FUNNELS.funnels["offer1"]).toBeDefined();
  });
});
