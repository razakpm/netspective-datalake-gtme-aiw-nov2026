// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ContentView } from "../src/app/content/content-view.js";
import { CatalogueApiError } from "../src/lib/catalogue-http.js";
import { fakeContentApi, opportunity } from "./content-fakes.js";

// Feature 009 task T073.
afterEach(cleanup);
describe("the content view", () => {
  it("lists opportunities with status and flags, and filters", async () => {
    const api = fakeContentApi({
      listOpportunities: vi
        .fn()
        .mockResolvedValue({ items: [opportunity({ flags: ["source_stale"] })] }),
    });
    render(<ContentView api={api} permissions={["content.read"]} />);
    expect(await screen.findByText(/Sender onboarding often slows/)).toBeTruthy();
    expect(screen.getByText(/A source is no longer current/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Create opportunity" })).toBeNull();
    fireEvent.change(screen.getByLabelText("Status"), { target: { value: "drafting" } });
    await waitFor(() =>
      expect(api.listOpportunities).toHaveBeenLastCalledWith({ status: "drafting", offerId: "" }),
    );
  });
  it("creates from a theme that only pre-fills the point, with sources", async () => {
    const api = fakeContentApi();
    render(<ContentView api={api} permissions={["content.read", "content.edit"]} />);
    await screen.findByText("No opportunities match.");
    fireEvent.change(screen.getByLabelText("Theme"), { target: { value: "ig_change_churn" } });
    expect((screen.getByLabelText("Substantive point") as HTMLTextAreaElement).value).toMatch(
      /implementation guide change/,
    );
    fireEvent.change(screen.getByLabelText("Source ids"), { target: { value: "h1" } });
    fireEvent.click(screen.getByRole("button", { name: "Create opportunity" }));
    await waitFor(() =>
      expect(api.createOpportunity).toHaveBeenCalledWith(
        expect.objectContaining({
          themeKey: "ig_change_churn",
          sources: [{ kind: "hypothesis", refId: "h1", role: "supporting" }],
        }),
      ),
    );
  });
  it("shows a refusal in plain words", async () => {
    const api = fakeContentApi({
      createOpportunity: vi
        .fn()
        .mockRejectedValue(new CatalogueApiError(422, ["opportunity_source_invalid"])),
    });
    render(<ContentView api={api} permissions={["content.read", "content.edit"]} />);
    await screen.findByText("No opportunities match.");
    fireEvent.change(screen.getByLabelText("Substantive point"), {
      target: { value: "A point long enough." },
    });
    fireEvent.change(screen.getByLabelText("Source ids"), { target: { value: "h1" } });
    fireEvent.click(screen.getByRole("button", { name: "Create opportunity" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/validated, current hypothesis/);
  });
});
