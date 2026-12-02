// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ScopePanel } from "../src/app/qualifications/[id]/scope-panel.js";
import { CatalogueApiError } from "../src/lib/catalogue-http.js";
import {
  evaluation,
  fakeQualificationApi,
  qualification,
  scopeRequest,
} from "./qualification-fakes.js";

// Task T070: the scope request for a paid engagement.
afterEach(cleanup);
const EDIT = ["qualification.read", "scope.requests.edit"];
const qualified = (over = {}) =>
  qualification({ evaluation: evaluation({ sqlMet: true, conditions: [] }), ...over });

function mount(
  q = qualified(),
  api = fakeQualificationApi(),
  permissions: readonly string[] = EDIT,
) {
  render(<ScopePanel qualification={q} api={api} permissions={permissions} />);
  return { api };
}

describe("creating", () => {
  it("lists the unmet conditions and offers no form while the account is not sales-qualified", async () => {
    mount(qualification());
    expect(await screen.findByText(/Still unmet/)).toBeTruthy();
    expect(
      screen.getByText(/A named economic buyer, confirmed by the buyer organisation/),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Create/ })).toBeNull();
  });
  it("creates a Sender Readiness Sprint request from the scope fields, with the engagement type fixed by the offer", async () => {
    const { api } = mount();
    expect(
      await screen.findByRole("heading", { name: "Scope request: Sender Readiness Sprint" }),
    ).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/Formats/), { target: { value: "HL7 v2" } });
    fireEvent.change(screen.getByLabelText(/Sources/), { target: { value: "Source system A" } });
    fireEvent.change(screen.getByLabelText(/Senders/), { target: { value: "Sender A\nSender B" } });
    fireEvent.change(screen.getByLabelText("Use case"), {
      target: { value: "Onboard senders faster" },
    });
    fireEvent.change(screen.getByLabelText(/Environment/), {
      target: { value: "test environment" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create Sender Readiness Sprint request" }));
    await waitFor(() =>
      expect(api.createScopeRequest).toHaveBeenCalledWith({
        qualificationId: "q1",
        engagementTypeKey: "sender_readiness_sprint",
        formats: ["HL7 v2"],
        sources: ["Source system A"],
        senders: ["Sender A", "Sender B"],
        useCase: "Onboard senders faster",
        environment: "test environment",
      }),
    );
  });
  it("starts an Input Audit from the workshop's draft scope", async () => {
    mount(
      qualified({
        offerId: "offer-6",
        suggestedScope: { useCase: "Readmission risk pilot", sources: ["Source system A"] },
      }),
    );
    expect(await screen.findByRole("heading", { name: "Scope request: Input Audit" })).toBeTruthy();
    expect((screen.getByLabelText("Use case") as HTMLInputElement).value).toBe(
      "Readmission risk pilot",
    );
    expect((screen.getByLabelText(/Sources/) as HTMLTextAreaElement).value).toBe("Source system A");
  });
  it("has no price, staffing, service-level or warranty control and says nothing is sent", async () => {
    mount();
    await screen.findByRole("heading", { name: /Scope request/ });
    const labels = [...document.querySelectorAll("label")]
      .map((l) => l.textContent ?? "")
      .join(" ");
    expect(labels).not.toMatch(
      /\b(price|fee|discount|staffing|headcount|SLA|service level|warranty|amount)\b/i,
    );
    expect(screen.getByText(/nothing is sent to the buyer/)).toBeTruthy();
  });
  it("turns a refusal into a plain sentence", async () => {
    const api = fakeQualificationApi({
      createScopeRequest: vi.fn().mockRejectedValue(new CatalogueApiError(422, ["sources_limit"])),
    });
    mount(qualified({ offerId: "offer-6" }), api);
    await screen.findByRole("heading", { name: /Input Audit/ });
    fireEvent.click(screen.getByRole("button", { name: "Create Input Audit request" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/one or two sources/);
  });
  it("shows no controls without the scope request right", async () => {
    mount(qualified(), fakeQualificationApi(), ["qualification.read"]);
    await screen.findByRole("heading", { name: /Scope request/ });
    expect(screen.queryByRole("button", { name: /Create/ })).toBeNull();
  });
});

describe("revising and withdrawing", () => {
  it("revises with a reason", async () => {
    const api = fakeQualificationApi({
      scopeRequests: vi.fn().mockResolvedValue({ items: [scopeRequest()] }),
    });
    mount(qualified(), api);
    fireEvent.change(await screen.findByLabelText("Why this is changing"), {
      target: { value: "A second source was added" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save a new revision" }));
    await waitFor(() =>
      expect(api.reviseScopeRequest).toHaveBeenCalledWith("s1", {
        formats: ["HL7 v2"],
        sources: ["Source system A"],
        senders: ["Sender A"],
        useCase: "Onboard senders faster",
        environment: "test environment",
        changeReason: "A second source was added",
        lockNo: 1,
      }),
    );
  });
  it("shows the no-longer-supported notice, disables revision and still allows withdrawal with a reason", async () => {
    const api = fakeQualificationApi({
      scopeRequests: vi.fn().mockResolvedValue({
        items: [scopeRequest({ supported: false, notice: "no_longer_supported" })],
      }),
    });
    mount(qualification(), api);
    expect(await screen.findByText(/No longer supported by the qualification/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Save a new revision" })).toBeNull();
    fireEvent.change(screen.getByLabelText("Why withdraw it"), {
      target: { value: "The buyer changed plans" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Withdraw request" }));
    await waitFor(() =>
      expect(api.withdrawScopeRequest).toHaveBeenCalledWith("s1", {
        reason: "The buyer changed plans",
        lockNo: 1,
      }),
    );
  });
  it("shows a withdrawn request as final, with its reason", async () => {
    const api = fakeQualificationApi({
      scopeRequests: vi.fn().mockResolvedValue({
        items: [
          scopeRequest({
            state: "withdrawn",
            withdrawReason: "The buyer changed plans",
            supported: false,
          }),
        ],
      }),
    });
    mount(qualified(), api);
    expect(await screen.findByText(/Withdrawn because: The buyer changed plans/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Withdraw request" })).toBeNull();
  });
});
