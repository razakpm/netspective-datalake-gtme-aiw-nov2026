// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { OutcomePanel } from "../src/app/qualifications/[id]/outcome-panel.js";
import { CatalogueApiError } from "../src/lib/catalogue-http.js";
import { evaluation, fakeQualificationApi, qualification } from "./qualification-fakes.js";

// Task T069: the outcome, its reasons and the Offer 6 scoping call.
afterEach(cleanup);
const CONFIRM = ["qualification.read", "qualification.confirm", "qualification.edit"];

function mount(
  q = qualification(),
  permissions: readonly string[] = CONFIRM,
  api = fakeQualificationApi(),
) {
  const onChanged = vi.fn().mockResolvedValue(undefined);
  render(
    <OutcomePanel qualification={q} api={api} permissions={permissions} onChanged={onChanged} />,
  );
  return { api, onChanged };
}

describe("the outcome", () => {
  it("shows no controls without the confirm right", () => {
    mount(qualification(), ["qualification.read"]);
    expect(screen.queryByRole("button", { name: "Record outcome" })).toBeNull();
    expect(screen.getByText("No outcome has been recorded.")).toBeTruthy();
  });
  it("records not qualified with a reason from the list", async () => {
    const { api, onChanged } = mount();
    fireEvent.change(screen.getByLabelText("Reason"), { target: { value: "no_clear_owner" } });
    fireEvent.click(screen.getByRole("button", { name: "Record outcome" }));
    await waitFor(() =>
      expect(api.recordOutcome).toHaveBeenCalledWith("q1", {
        outcome: "not_qualified",
        reasonKey: "no_clear_owner",
      }),
    );
    expect(onChanged).toHaveBeenCalled();
  });
  it("disables qualified while the rules say not sales-qualified, and says why", () => {
    mount();
    fireEvent.change(screen.getByLabelText("Outcome"), { target: { value: "qualified" } });
    expect(
      screen.getByText(/Qualified is possible only when the rules say sales-qualified/),
    ).toBeTruthy();
    expect(
      (screen.getByRole("button", { name: "Record outcome" }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });
  it("allows qualified when the rules say sales-qualified, with no reason", async () => {
    const q = qualification({ evaluation: evaluation({ sqlMet: true }) });
    const { api } = mount(q);
    fireEvent.change(screen.getByLabelText("Outcome"), { target: { value: "qualified" } });
    expect(screen.queryByLabelText("Reason")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Record outcome" }));
    await waitFor(() =>
      expect(api.recordOutcome).toHaveBeenCalledWith("q1", { outcome: "qualified" }),
    );
  });
  it("needs notes for other, takes a revisit date for defer with a no-message note", async () => {
    const { api } = mount();
    fireEvent.change(screen.getByLabelText("Outcome"), { target: { value: "defer" } });
    fireEvent.change(screen.getByLabelText("Reason"), { target: { value: "other" } });
    expect(screen.getByText(/Notes \(required\)/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/Notes/), { target: { value: "Buyer is on leave" } });
    fireEvent.change(screen.getByLabelText(/Revisit on \(shown only; nothing is sent/), {
      target: { value: "2027-02-01" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Record outcome" }));
    await waitFor(() =>
      expect(api.recordOutcome).toHaveBeenCalledWith("q1", {
        outcome: "defer",
        reasonKey: "other",
        notes: "Buyer is on leave",
        revisitOn: "2027-02-01",
      }),
    );
  });
  it("shows the history and asks why from the second entry on", async () => {
    const q = qualification({
      outcomes: [
        {
          id: "o1",
          outcome: "defer",
          reasonKey: "timing_not_established",
          notes: null,
          revisitOn: "2027-02-01",
          changeReason: null,
          sqlMet: false,
          recordedBy: "lead-1",
          recordedAt: "2026-12-02T10:00:00.000Z",
        },
      ],
    });
    const { api } = mount(q);
    expect(
      screen.getByText(
        /Defer · Timing not established · revisit 2027-02-01 \(no message is sent\)/,
      ),
    ).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Why this is changing"), {
      target: { value: "Timing is clearer" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Record outcome" }));
    await waitFor(() =>
      expect(api.recordOutcome).toHaveBeenCalledWith("q1", {
        outcome: "not_qualified",
        reasonKey: "no_clear_owner",
        changeReason: "Timing is clearer",
      }),
    );
  });
  it("turns a refusal into a plain sentence", async () => {
    const api = fakeQualificationApi({
      recordOutcome: vi.fn().mockRejectedValue(new CatalogueApiError(422, ["price_stated"])),
    });
    mount(qualification(), CONFIRM, api);
    fireEvent.click(screen.getByRole("button", { name: "Record outcome" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/Do not state a price/);
  });
});

describe("the scoping call (Offer 6)", () => {
  it("is offered for Offer 6 to a holder of the edit right, and not for Offer 1", async () => {
    mount(qualification({ offerId: "offer-1" }));
    expect(screen.queryByText("Record a scoping call")).toBeNull();
    cleanup();
    const { api } = mount(qualification({ offerId: "offer-6" }));
    fireEvent.change(screen.getByLabelText("Date of the call"), {
      target: { value: "2026-12-02" },
    });
    fireEvent.change(screen.getByLabelText(/Who attended/), {
      target: { value: "Lead, buyer lead" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Record scoping call" }));
    await waitFor(() =>
      expect(api.recordScopingCall).toHaveBeenCalledWith("q1", {
        calledOn: "2026-12-02",
        attendees: "Lead, buyer lead",
      }),
    );
  });
});
