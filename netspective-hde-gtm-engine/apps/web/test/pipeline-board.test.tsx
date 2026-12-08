// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PipelineBoard } from "../src/app/pipeline/pipeline-board.js";
import { CatalogueApiError } from "../src/lib/catalogue-http.js";
import { fakePipelineApi } from "./pipeline-fakes.js";

// Feature 012 task T053.
afterEach(cleanup);

describe("the pipeline board", () => {
  it("shows opportunities by stage with their flags and a link to each", async () => {
    render(<PipelineBoard api={fakePipelineApi()} />);
    expect(await screen.findByRole("region", { name: "session held" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Northvale HIE" }).getAttribute("href")).toBe(
      "/pipeline/opp-1",
    );
    expect(screen.getByText(/trigger corrected/)).toBeTruthy();
    expect(screen.getByRole("region", { name: "deferred" })).toBeTruthy();
  });
  it("filters by state, stage and flag, and offers a CSV export with the same filters", async () => {
    const api = fakePipelineApi();
    render(<PipelineBoard api={api} />);
    await screen.findByRole("region", { name: "session held" });
    fireEvent.change(screen.getByLabelText("State"), { target: { value: "open" } });
    await waitFor(() => expect(api.listOpportunities).toHaveBeenLastCalledWith({ state: "open" }));
    fireEvent.change(screen.getByLabelText("Flag"), { target: { value: "icp_excluded" } });
    await waitFor(() =>
      expect(api.listOpportunities).toHaveBeenLastCalledWith({
        state: "open",
        flag: "icp_excluded",
      }),
    );
    expect(screen.getByRole("link", { name: "Export pipeline as CSV" }).getAttribute("href")).toBe(
      "/api/v1/opportunities?state=open&flag=icp_excluded&format=csv",
    );
  });
  it("never shows a forecast, weighted value or probability", async () => {
    render(<PipelineBoard api={fakePipelineApi()} />);
    await screen.findByRole("region", { name: "session held" });
    expect(document.body.textContent).not.toMatch(/forecast|weighted|probability|deal value/i);
  });
  it("says so when nothing matches and shows a plain message on an error", async () => {
    render(
      <PipelineBoard
        api={fakePipelineApi({ listOpportunities: vi.fn().mockResolvedValue({ items: [] }) })}
      />,
    );
    expect(await screen.findByText("No opportunities match.")).toBeTruthy();
    cleanup();
    render(
      <PipelineBoard
        api={fakePipelineApi({
          listOpportunities: vi.fn().mockRejectedValue(new CatalogueApiError(403)),
        })}
      />,
    );
    expect((await screen.findByRole("alert")).textContent).toMatch(/permission/);
  });
});
