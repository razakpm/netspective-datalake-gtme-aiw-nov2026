// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Reports } from "../src/app/analytics/reports.js";
import { CatalogueApiError } from "../src/lib/catalogue-http.js";
import { FILTERS, fakePipelineApi } from "./pipeline-fakes.js";

// Feature 012 task T055.
afterEach(cleanup);

describe("the reports", () => {
  it("lists the system reports and the caller's copies with their question", async () => {
    render(<Reports api={fakePipelineApi()} initial={FILTERS} />);
    const list = await screen.findByRole("region", { name: "Reports" });
    const items = within(list)
      .getAllByRole("listitem")
      .map((i) => i.textContent);
    expect(items[0]).toMatch(
      /Loss and deferral reasons · Why are opportunities lost or deferred\?/,
    );
    expect(items[1]).toMatch(/My time in stage \(your copy\)/);
  });
  it("runs a report with the chosen period and shows its rows, filters and computed time", async () => {
    const api = fakePipelineApi();
    render(<Reports api={api} initial={FILTERS} />);
    fireEvent.click(await screen.findByRole("button", { name: "Run Loss and deferral reasons" }));
    const result = await screen.findByLabelText("Result");
    expect(api.runReport).toHaveBeenCalledWith("report-loss_defer_reasons", FILTERS);
    expect(within(result).getAllByRole("row")).toHaveLength(3);
    expect(result.textContent).toMatch(
      /2026-12-01 to 2026-12-31 · ICP all · offer all · computed 2026-12-05 09:00/,
    );
    expect(within(result).getByText("no budget".replace(" ", "_"))).toBeTruthy();
    expect(
      within(result).getByRole("link", { name: "Export report as CSV" }).getAttribute("href"),
    ).toBe(
      "/api/v1/analytics/reports/report-loss_defer_reasons/run?from=2026-12-01&to=2026-12-31&icp=all&offer=all&format=csv",
    );
  });
  it("runs a saved copy with its own filters", async () => {
    const api = fakePipelineApi();
    render(<Reports api={api} initial={FILTERS} />);
    fireEvent.click(await screen.findByRole("button", { name: "Run My time in stage" }));
    await screen.findByLabelText("Result");
    expect(api.runReport).toHaveBeenCalledWith("copy-1", {
      ...FILTERS,
      from: "2026-12-01",
      to: "2026-12-31",
    });
  });
  it("saves a copy under a name, then lists again", async () => {
    const api = fakePipelineApi();
    render(<Reports api={api} initial={FILTERS} />);
    fireEvent.click(await screen.findByRole("button", { name: "Run Loss and deferral reasons" }));
    await screen.findByLabelText("Result");
    const save = () => screen.getByRole("button", { name: "Save a copy" }) as HTMLButtonElement;
    expect(save().disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Name for a copy"), { target: { value: "My losses" } });
    fireEvent.click(save());
    await waitFor(() =>
      expect(api.saveReportCopy).toHaveBeenCalledWith({
        reportKey: "loss_defer_reasons",
        name: "My losses",
        filters: FILTERS,
      }),
    );
    await waitFor(() => expect(vi.mocked(api.listReports).mock.calls.length).toBeGreaterThan(1));
  });
  it("says so when a report has no rows, and shows a plain message for a refusal", async () => {
    const empty = fakePipelineApi({
      runReport: vi.fn().mockResolvedValue({
        report: {
          id: "r",
          reportKey: "time_in_stage",
          name: "Time in stage",
          filters: {},
          system: true,
        },
        filters: FILTERS,
        computedAt: "2026-12-05T09:00:00.000Z",
        columns: ["stage"],
        rows: [],
      }),
    });
    render(<Reports api={empty} initial={FILTERS} />);
    fireEvent.click(await screen.findByRole("button", { name: "Run Loss and deferral reasons" }));
    expect(await screen.findByText("No data for this period.")).toBeTruthy();
    cleanup();
    const refused = fakePipelineApi({
      runReport: vi.fn().mockRejectedValue(new CatalogueApiError(422, ["invalid_period"])),
    });
    render(<Reports api={refused} initial={FILTERS} />);
    fireEvent.click(await screen.findByRole("button", { name: "Run Loss and deferral reasons" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/period/);
  });
});
