// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AssetEditor } from "../src/app/content/[id]/asset-editor.js";
import { CatalogueApiError } from "../src/lib/catalogue-http.js";
import { asset, fakeContentApi } from "./content-fakes.js";

// Feature 009 task T074.
afterEach(cleanup);
describe("the asset editor", () => {
  it("shows the parts, claim highlights, inputs and findings with the suggested removal", async () => {
    render(
      <AssetEditor id="as1" api={fakeContentApi()} permissions={["content.read"]} userId="u1" />,
    );
    expect(await screen.findByText("A practical note on sender onboarding")).toBeTruthy();
    expect(
      screen.getByText("Sender onboarding often stalls at the rejection review step.").tagName,
    ).toBe("MARK");
    expect(screen.getByText(/uses: Their role \(integration_lead\)/)).toBeTruthy();
    expect(screen.getByText(/Suggestion: Remove this statement/)).toBeTruthy();
    expect(screen.getByText(/Do not enter patient/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Approve version" })).toBeNull();
  });
  it("disables approval with a blocking finding and for the author; rejects with a reason", async () => {
    const api = fakeContentApi();
    render(
      <AssetEditor
        id="as1"
        api={api}
        permissions={["content.read", "content.approve"]}
        userId="u2"
      />,
    );
    const approve = (await screen.findByRole("button", {
      name: "Approve version",
    })) as HTMLButtonElement;
    expect(approve.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Reason (needed to reject)"), {
      target: { value: "Uses an SLA" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Reject version" }));
    await waitFor(() =>
      expect(api.review).toHaveBeenCalledWith("v1", {
        decision: "rejected",
        reason: "Uses an SLA",
      }),
    );
    cleanup();
    render(
      <AssetEditor
        id="as1"
        api={api}
        permissions={["content.read", "content.approve"]}
        userId="author-1"
      />,
    );
    expect(await screen.findByText(/another reviewer must review it/)).toBeTruthy();
  });
  it("approves a clean version written by someone else", async () => {
    const clean = asset();
    clean.versions[0]!.findings = [];
    const api = fakeContentApi({ getAsset: vi.fn().mockResolvedValue(clean) });
    render(
      <AssetEditor
        id="as1"
        api={api}
        permissions={["content.read", "content.approve"]}
        userId="u2"
      />,
    );
    fireEvent.click(await screen.findByRole("button", { name: "Approve version" }));
    await waitFor(() => expect(api.review).toHaveBeenCalledWith("v1", { decision: "approved" }));
  });
  it("shows the assistant's notice when it is off", async () => {
    const api = fakeContentApi({
      requestDraft: vi
        .fn()
        .mockRejectedValue(new CatalogueApiError(503, ["ai_unavailable", "off"])),
    });
    render(
      <AssetEditor id="as1" api={api} permissions={["content.read", "content.edit"]} userId="u2" />,
    );
    fireEvent.click(await screen.findByRole("button", { name: "Ask for a draft" }));
    expect((await screen.findByRole("status")).textContent).toMatch(/No suggestion is available/);
  });
});
