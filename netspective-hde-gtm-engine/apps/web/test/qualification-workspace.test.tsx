// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { QualificationWorkspace } from "../src/app/qualifications/[id]/qualification-workspace.js";
import { CatalogueApiError } from "../src/lib/catalogue-http.js";
import { evaluation, fakeQualificationApi, qualification } from "./qualification-fakes.js";

// Task T066: the condition checklist first, notices, earlier qualifications and the panels below.
afterEach(cleanup);
const READ = ["qualification.read"];

describe("the checklist", () => {
  it("shows each condition met or unmet with the reason and what would meet it, and the rule version as a hypothesis", async () => {
    const api = fakeQualificationApi();
    render(<QualificationWorkspace id="q1" permissions={READ} api={api} />);
    expect(await screen.findByRole("heading", { name: "Not sales-qualified yet" })).toBeTruthy();
    expect(
      screen.getByText(/A named economic buyer, confirmed by the buyer organisation/),
    ).toBeTruthy();
    expect(screen.getByText(/Missing: nothing is recorded yet/)).toBeTruthy();
    expect(screen.getByText(/What would meet it: Record the economic buyer/)).toBeTruthy();
    expect(screen.getByText("Met", { selector: "strong" })).toBeTruthy();
    expect(screen.getByText(/Rule version 1/)).toBeTruthy();
    expect(screen.getByLabelText("Target status: hypothesis")).toBeTruthy();
    expect(
      screen.getByText(/The rules decide; a draft or an opinion cannot change this result/),
    ).toBeTruthy();
  });
  it("shows sales-qualified when every condition is met", async () => {
    const api = fakeQualificationApi({
      get: vi.fn().mockResolvedValue(
        qualification({
          evaluation: evaluation({
            sqlMet: true,
            conditions: [
              { key: "economic_buyer_named_confirmed", met: true, why: "met", wouldMeet: null },
            ],
          }),
        }),
      ),
    });
    render(<QualificationWorkspace id="q1" permissions={READ} api={api} />);
    expect(await screen.findByRole("heading", { name: "Sales-qualified" })).toBeTruthy();
  });
  it("says never sales-qualified with the reason for Offer 5 or an offer with no rule", async () => {
    const api = fakeQualificationApi({
      get: vi.fn().mockResolvedValue(
        qualification({
          offerId: "offer-5",
          evaluation: evaluation({
            never: true,
            neverReason:
              "A download of the CCDA-to-FHIR register is first-party engagement, not qualification.",
            conditions: [],
          }),
        }),
      ),
    });
    render(<QualificationWorkspace id="q1" permissions={READ} api={api} />);
    expect(await screen.findByRole("heading", { name: "Never sales-qualified" })).toBeTruthy();
    expect(screen.getByText(/first-party engagement/)).toBeTruthy();
  });
});

describe("notices and history", () => {
  it("shows suppression, consent, needs-review and rule-change notices, and earlier qualifications read only", async () => {
    const api = fakeQualificationApi({
      get: vi.fn().mockResolvedValue(
        qualification({
          notices: [
            "contact_suppressed",
            "consent_withdrawn",
            "fact_needs_review",
            "rule_version_changed",
          ],
          earlierQualificationIds: ["q0"],
        }),
      ),
    });
    render(<QualificationWorkspace id="q1" permissions={READ} api={api} />);
    expect(await screen.findByText(/This contact is suppressed/)).toBeTruthy();
    expect(screen.getByText(/Consent to be contacted has been withdrawn/)).toBeTruthy();
    expect(screen.getByText(/Some evidence was flagged or contradicted/)).toBeTruthy();
    expect(screen.getByText(/The rules changed since the first evaluation/)).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "An earlier qualification" }).getAttribute("href"),
    ).toBe("/qualifications/q0");
  });
  it("shows a plain message when the qualification cannot be read", async () => {
    const api = fakeQualificationApi({
      get: vi.fn().mockRejectedValue(new CatalogueApiError(404)),
    });
    render(<QualificationWorkspace id="nope" permissions={READ} api={api} />);
    expect((await screen.findByRole("alert")).textContent).toMatch(/no longer exists/);
  });
});

describe("permissions", () => {
  it("shows no controls to a reader and no price, staffing, service-level or warranty control to anyone", async () => {
    const api = fakeQualificationApi();
    const { container } = render(<QualificationWorkspace id="q1" permissions={READ} api={api} />);
    await screen.findByRole("heading", { name: /Not sales-qualified/ });
    expect(screen.queryByRole("button", { name: "Record" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Confirm" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Record outcome" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Ask for a draft" })).toBeNull();
    expect(container.textContent ?? "").not.toMatch(/\bprice\b.*input/i);
    cleanup();
    const full = render(
      <QualificationWorkspace
        id="q1"
        permissions={[
          "qualification.read",
          "qualification.edit",
          "qualification.confirm",
          "scope.requests.edit",
        ]}
        api={api}
      />,
    );
    await screen.findByRole("heading", { name: /Not sales-qualified/ });
    expect(screen.getByRole("button", { name: "Ask for a draft" })).toBeTruthy();
    const labels = [...full.container.querySelectorAll("label")]
      .map((l) => l.textContent ?? "")
      .join(" ");
    expect(labels).not.toMatch(
      /\b(price|fee|discount|staffing|headcount|SLA|service level|warranty|amount)\b/i,
    );
  });
});

describe("the first load (SC-006)", () => {
  it("renders the checklist and the sales-qualified result before any other panel, with nothing to open", async () => {
    render(<QualificationWorkspace id="q1" permissions={READ} api={fakeQualificationApi()} />);
    const checklist = await screen.findByRole("region", { name: "Sales-qualified conditions" });
    const facts = screen.getByRole("region", { name: "Qualification facts" });
    expect(
      checklist.compareDocumentPosition(facts) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(checklist.querySelector("details")).toBeNull();
    expect(checklist.textContent).toMatch(/Not sales-qualified yet/);
    expect(checklist.textContent).toMatch(/Met|Unmet/);
  });
});
