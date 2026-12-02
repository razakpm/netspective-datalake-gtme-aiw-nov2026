// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AssistantPanel } from "../src/app/qualifications/[id]/assistant-panel.js";
import { CatalogueApiError } from "../src/lib/catalogue-http.js";
import { draft, fakeQualificationApi } from "./qualification-fakes.js";

// Task T068: the assistant's draft, proposed as hypotheses only.
afterEach(cleanup);

function mount(api = fakeQualificationApi()) {
  const onAccepted = vi.fn().mockResolvedValue(undefined);
  render(<AssistantPanel qualificationId="q1" api={api} onAccepted={onAccepted} />);
  return { api, onAccepted };
}

describe("the assistant panel", () => {
  it("states that it cannot confirm and that the notes are not stored", async () => {
    mount();
    expect(await screen.findByText(/cannot confirm anything: a person confirms/)).toBeTruthy();
    expect(screen.getByText(/Pasted notes are not stored/)).toBeTruthy();
  });
  it("asks for a draft with the pasted notes, which are cleared afterwards", async () => {
    const { api } = mount();
    const notes = screen.getByLabelText(/Notes to read/) as HTMLTextAreaElement;
    fireEvent.change(notes, { target: { value: "On the call the delay is at rejection review." } });
    fireEvent.click(screen.getByRole("button", { name: "Ask for a draft" }));
    await waitFor(() =>
      expect(api.requestAssessment).toHaveBeenCalledWith(
        "q1",
        "On the call the delay is at rejection review.",
      ),
    );
    await waitFor(() => expect(notes.value).toBe(""));
  });
  it("shows the verdict, proposed values as hypothesised, unknowns, and a rule conflict and injection notice", async () => {
    const api = fakeQualificationApi({
      assessments: vi.fn().mockResolvedValue({
        items: [
          draft({ verdict: "qualified", ruleConflict: true, injectionFlagged: true, dropped: 2 }),
        ],
      }),
    });
    mount(api);
    expect(
      await screen.findByText(/Draft verdict: Qualified · confidence medium · needs review/),
    ).toBeTruthy();
    expect(
      screen.getByText(/the rules say the account is not sales-qualified. The rule result stands/),
    ).toBeTruthy();
    expect(screen.getByText(/instructions to the assistant. They were ignored/)).toBeTruthy();
    expect(screen.getByText(/Impact: Hypothesised New senders wait weeks/)).toBeTruthy();
    expect(screen.getByText(/Unknown: Who owns the pilot/)).toBeTruthy();
    expect(screen.getByText(/2 item\(s\) were left out/)).toBeTruthy();
  });
  it("accepts chosen values only as hypotheses, and dismisses", async () => {
    const api = fakeQualificationApi({
      assessments: vi.fn().mockResolvedValue({ items: [draft()] }),
    });
    const { onAccepted } = mount(api);
    const accept = await screen.findByRole("button", {
      name: "Accept chosen values as hypotheses",
    });
    expect((accept as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByLabelText("Accept Impact"));
    fireEvent.click(accept);
    await waitFor(() => expect(api.acceptAssessment).toHaveBeenCalledWith("d1", ["impact"]));
    await waitFor(() => expect(onAccepted).toHaveBeenCalled());
    fireEvent.click(screen.getByRole("button", { name: "Dismiss draft" }));
    await waitFor(() => expect(api.dismissAssessment).toHaveBeenCalledWith("d1"));
  });
  it("disables acceptance for an out-of-date draft", async () => {
    const api = fakeQualificationApi({
      assessments: vi.fn().mockResolvedValue({ items: [draft({ outOfDate: true })] }),
    });
    mount(api);
    expect(await screen.findByText(/A fact changed after this draft was made/)).toBeTruthy();
    expect(screen.queryByLabelText("Accept Impact")).toBeNull();
    expect(
      (
        screen.getByRole("button", {
          name: "Accept chosen values as hypotheses",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
  });
  it("tells the lead when the assistant is off or unavailable", async () => {
    const api = fakeQualificationApi({
      requestAssessment: vi.fn().mockRejectedValue(new CatalogueApiError(503, ["ai_unavailable"])),
    });
    mount(api);
    fireEvent.click(screen.getByRole("button", { name: "Ask for a draft" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/No suggestion is available/);
  });
  it("warns about patient-like notes", () => {
    mount();
    fireEvent.change(screen.getByLabelText(/Notes to read/), {
      target: { value: "MRN: 00123456" },
    });
    expect(screen.getByRole("note").textContent).toMatch(/patient or personal health information/);
  });
});
