// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FactsPanel } from "../src/app/qualifications/[id]/facts-panel.js";
import { CatalogueApiError } from "../src/lib/catalogue-http.js";
import { DIMENSIONS, fact, fakeQualificationApi, qualification } from "./qualification-fakes.js";

// Task T067: the ten dimensions with the budget owner inside the funding path.
afterEach(cleanup);
const EDIT = ["qualification.read", "qualification.edit"];
const BOTH = [...EDIT, "qualification.confirm"];
const evidence = {
  id: "e1",
  kind: "note" as const,
  evidenceRefId: null,
  note: "The buyer lead said on the call that they decide",
  source: "call" as const,
  statedByLabel: "Buyer lead",
  occurredOn: "2026-12-02",
  buyerStatement: true,
  flagged: false,
  recordedAt: "2026-12-02T10:00:00.000Z",
};

function mount(permissions: readonly string[], q = qualification(), api = fakeQualificationApi()) {
  const onChanged = vi.fn().mockResolvedValue(undefined);
  render(
    <FactsPanel qualification={q} api={api} permissions={permissions} onChanged={onChanged} />,
  );
  return { api, onChanged };
}

describe("the facts", () => {
  it("shows ten dimensions and the budget owner inside the funding path, unknown as unknown", () => {
    mount(["qualification.read"]);
    expect(DIMENSIONS).toHaveLength(10);
    expect(screen.getAllByRole("article")).toHaveLength(11);
    expect(screen.getByRole("article", { name: "Data or AI budget owner" })).toBeTruthy();
    const unknown = screen.getByRole("article", { name: "Economic buyer" });
    expect(within(unknown).getByText(/Unknown: nothing is recorded yet/)).toBeTruthy();
    expect(unknown.textContent).not.toMatch(/gap|failure/i);
  });
  it("shows a hypothesis as a hypothesis, with its basis, evidence marks and history", () => {
    const q = qualification({
      facts: DIMENSIONS.map((d) =>
        d === "economic_buyer"
          ? fact(d, {
              status: "hypothesised",
              value: { name: "Pat Example", role: "Chief data officer" },
              basis: "Named on a public page",
              evidence: [{ ...evidence, buyerStatement: false, flagged: true }],
            })
          : fact(d),
      ),
    });
    mount(["qualification.read"], q);
    const card = screen.getByRole("article", { name: "Economic buyer" });
    expect(within(card).getByText(/This is a hypothesis, not a confirmed fact/)).toBeTruthy();
    expect(within(card).getByText(/Pat Example, Chief data officer/)).toBeTruthy();
    expect(within(card).getByText(/rests on: Named on a public page/)).toBeTruthy();
    expect(within(card).getByText(/not a buyer statement · flagged/)).toBeTruthy();
    expect(within(card).getByText("History (1)")).toBeTruthy();
  });
  it("flags needs review and a suppressed person without changing the status text", () => {
    const q = qualification({
      facts: DIMENSIONS.map((d) =>
        d === "champion"
          ? fact(d, {
              status: "confirmed",
              needsReview: true,
              suppressedPerson: true,
              value: { name: "Sam Example", role: "Integration lead" },
            })
          : fact(d),
      ),
    });
    mount(["qualification.read"], q);
    const card = screen.getByRole("article", { name: "Champion" });
    expect(within(card).getByText(/Needs review/)).toBeTruthy();
    expect(within(card).getByText(/suppressed or has withdrawn consent/)).toBeTruthy();
    expect(within(card).getByRole("heading").textContent).toMatch(/Confirmed/);
  });
});

describe("recording and confirming", () => {
  it("shows no record or confirm control to a reader", () => {
    mount(["qualification.read"]);
    expect(screen.queryByRole("button", { name: "Record" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Confirm" })).toBeNull();
    expect(screen.queryByText("Add an evidence note")).toBeNull();
  });
  it("shows Record but not Confirm without the confirm right", () => {
    mount(EDIT);
    expect(screen.getAllByRole("button", { name: "Record" }).length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: "Confirm" })).toBeNull();
  });
  it("records a hypothesis for a person with a typed name and role, never from a title", async () => {
    const q = qualification({ evidence: [evidence] });
    const { api, onChanged } = mount(EDIT, q);
    const card = screen.getByRole("article", { name: "Economic buyer" });
    fireEvent.change(within(card).getByLabelText(/Name \(typed/), {
      target: { value: "Pat Example" },
    });
    fireEvent.change(within(card).getByLabelText(/^Role \(as the buyer confirmed it\)/), {
      target: { value: "Chief data officer" },
    });
    fireEvent.change(within(card).getByLabelText("What this rests on"), {
      target: { value: "Named on a public page" },
    });
    fireEvent.click(within(card).getByLabelText(/The buyer lead said/));
    fireEvent.click(within(card).getByRole("button", { name: "Record" }));
    await waitFor(() =>
      expect(api.recordFact).toHaveBeenCalledWith("f-economic_buyer", {
        status: "hypothesised",
        value: { name: "Pat Example", role: "Chief data officer" },
        basis: "Named on a public page",
        evidenceIds: ["e1"],
        lockNo: 1,
      }),
    );
    expect(onChanged).toHaveBeenCalled();
  });
  it("confirms with a source, a date and evidence, and asks why when it replaces a recorded value", async () => {
    const q = qualification({
      evidence: [evidence],
      facts: DIMENSIONS.map((d) =>
        d === "economic_buyer"
          ? fact(d, {
              status: "hypothesised",
              value: { name: "Pat Example", role: "CDO" },
              lockNo: 3,
            })
          : fact(d),
      ),
    });
    const { api } = mount(BOTH, q);
    const card = screen.getByRole("article", { name: "Economic buyer" });
    fireEvent.change(within(card).getByLabelText("Date"), { target: { value: "2026-12-02" } });
    fireEvent.click(within(card).getByLabelText(/The buyer lead said/));
    fireEvent.change(within(card).getByLabelText("Why it is changing"), {
      target: { value: "Confirmed on the call" },
    });
    fireEvent.click(within(card).getByRole("button", { name: "Confirm" }));
    await waitFor(() =>
      expect(api.confirmFact).toHaveBeenCalledWith("f-economic_buyer", {
        source: "call",
        occurredOn: "2026-12-02",
        evidenceIds: ["e1"],
        value: { name: "Pat Example", role: "CDO" },
        changeReason: "Confirmed on the call",
        lockNo: 3,
      }),
    );
  });
  it("turns a refusal into a plain sentence", async () => {
    const api = fakeQualificationApi({
      confirmFact: vi
        .fn()
        .mockRejectedValue(new CatalogueApiError(422, ["buyer_statement_required"])),
    });
    mount(BOTH, qualification({ evidence: [evidence] }), api);
    const card = screen.getByRole("article", { name: "Economic buyer" });
    fireEvent.click(within(card).getByRole("button", { name: "Confirm" }));
    expect((await within(card).findByRole("alert")).textContent).toMatch(
      /statement by someone at the buyer organisation/,
    );
  });
  it("offers none only for the funding path and a funding label rather than an amount", () => {
    mount(EDIT);
    const funding = screen.getByRole("article", { name: "Funding path" });
    expect(
      within(funding).getByRole("option", { name: /None \(confirmed there is no funding\)/ }),
    ).toBeTruthy();
    const impact = screen.getByRole("article", { name: "Impact" });
    expect(within(impact).queryByRole("option", { name: /None/ })).toBeNull();
    expect(within(funding).getByLabelText(/a label only/)).toBeTruthy();
  });
  it("adds an evidence note with the buyer-side attestation and flags evidence with a reason", async () => {
    const q = qualification({
      facts: DIMENSIONS.map((d) =>
        d === "champion"
          ? fact(d, {
              status: "confirmed",
              value: { name: "Sam Example", role: "Lead" },
              evidence: [evidence],
            })
          : fact(d),
      ),
    });
    const { api } = mount(EDIT, q);
    fireEvent.change(screen.getByLabelText(/What was said/), {
      target: { value: "The buyer lead said they decide" },
    });
    fireEvent.change(screen.getByLabelText("Said by"), { target: { value: "Buyer lead" } });
    fireEvent.change(screen.getAllByLabelText("Date")[0]!, { target: { value: "2026-12-02" } });
    fireEvent.click(
      screen.getByLabelText(/I attest that someone at the buyer organisation said this/),
    );
    fireEvent.click(screen.getByRole("button", { name: "Add note" }));
    await waitFor(() =>
      expect(api.addEvidence).toHaveBeenCalledWith("q1", {
        kind: "note",
        note: "The buyer lead said they decide",
        source: "call",
        statedByLabel: "Buyer lead",
        buyerSide: true,
        occurredOn: "2026-12-02",
      }),
    );
    const card = screen.getByRole("article", { name: "Champion" });
    fireEvent.click(within(card).getByRole("button", { name: "Flag as contradicted" }));
    fireEvent.change(within(card).getByLabelText("Why is this contradicted"), {
      target: { value: "A later call said otherwise" },
    });
    fireEvent.click(within(card).getByRole("button", { name: "Flag evidence" }));
    await waitFor(() =>
      expect(api.flagEvidence).toHaveBeenCalledWith("e1", "A later call said otherwise"),
    );
  });
  it("warns about patient-like text typed into a field", () => {
    mount(EDIT);
    fireEvent.change(screen.getByLabelText(/What was said/), {
      target: { value: "SSN 000-12-3456 was said" },
    });
    expect(screen.getAllByRole("note")[0]?.textContent).toMatch(
      /patient or personal health information/,
    );
  });
  it("shows funding signals as context only", () => {
    const q = qualification({
      fundingPath: {
        status: "unknown",
        category: null,
        budgetOwner: fact("budget_owner"),
        signalContext: [{ signalId: "s1", summary: "A state grant was announced" }],
      },
    });
    mount(["qualification.read"], q);
    expect(screen.getByText(/Funding signals \(context only, never a status\)/)).toBeTruthy();
    expect(screen.getByText("A state grant was announced")).toBeTruthy();
  });
});

describe("convergence additions", () => {
  const statement = {
    id: "p1",
    revisionNo: 1,
    statement: "Onboarding takes weeks",
    recordedAt: "2026-12-02T10:00:00.000Z",
  };
  const withStatements = () =>
    qualification({
      evidence: [evidence],
      problemStatements: [
        statement,
        { ...statement, id: "p2", revisionNo: 2, statement: "A revised statement" },
      ],
    });
  it("confirms the problem fact on the latest problem statement unless another is chosen", async () => {
    const { api } = mount(BOTH, withStatements());
    const card = screen.getByRole("article", { name: "Problem" });
    fireEvent.change(within(card).getByLabelText("Date"), { target: { value: "2026-12-02" } });
    fireEvent.click(within(card).getByLabelText(/The buyer lead said/));
    fireEvent.click(within(card).getByRole("button", { name: "Confirm" }));
    await waitFor(() =>
      expect(api.confirmFact).toHaveBeenCalledWith("f-problem", {
        source: "call",
        occurredOn: "2026-12-02",
        evidenceIds: ["e1"],
        value: { problemStatementId: "p2" },
        lockNo: 1,
      }),
    );
    fireEvent.change(within(card).getByLabelText("Problem statement"), { target: { value: "p1" } });
    fireEvent.click(within(card).getByRole("button", { name: "Confirm" }));
    await waitFor(() =>
      expect(api.confirmFact).toHaveBeenLastCalledWith(
        "f-problem",
        expect.objectContaining({ value: { problemStatementId: "p1" } }),
      ),
    );
  });
  it("records the problem fact as a hypothesis on a statement", async () => {
    const { api } = mount(EDIT, withStatements());
    const card = screen.getByRole("article", { name: "Problem" });
    fireEvent.change(within(card).getByLabelText("What this rests on"), {
      target: { value: "Said in the workshop" },
    });
    fireEvent.click(within(card).getByLabelText(/The buyer lead said/));
    fireEvent.click(within(card).getByRole("button", { name: "Record" }));
    await waitFor(() =>
      expect(api.recordFact).toHaveBeenCalledWith(
        "f-problem",
        expect.objectContaining({ status: "hypothesised", value: { problemStatementId: "p2" } }),
      ),
    );
  });
  it("asks for a problem statement first when there is none", () => {
    mount(EDIT);
    const card = screen.getByRole("article", { name: "Problem" });
    expect(
      within(card).getByText(/Add a problem statement in the buyer's words first/),
    ).toBeTruthy();
  });
  it("keeps an inferred role apart from the confirmed role and links the workshop contact", async () => {
    const { api } = mount(EDIT, qualification({ evidence: [evidence] }));
    const card = screen.getByRole("article", { name: "Economic buyer" });
    fireEvent.change(within(card).getByLabelText(/Name \(typed/), {
      target: { value: "Pat Example" },
    });
    fireEvent.change(within(card).getByLabelText(/^Role \(as the buyer confirmed it\)/), {
      target: { value: "Chief data officer" },
    });
    fireEvent.change(within(card).getByLabelText(/^Inferred role/), {
      target: { value: "Probably the decision maker" },
    });
    fireEvent.click(within(card).getByLabelText(/This is the workshop's contact/));
    fireEvent.change(within(card).getByLabelText("What this rests on"), {
      target: { value: "Named on the call" },
    });
    fireEvent.click(within(card).getByLabelText(/The buyer lead said/));
    fireEvent.click(within(card).getByRole("button", { name: "Record" }));
    await waitFor(() =>
      expect(api.recordFact).toHaveBeenCalledWith(
        "f-economic_buyer",
        expect.objectContaining({
          value: {
            name: "Pat Example",
            role: "Chief data officer",
            inferredRole: "Probably the decision maker",
            contactId: "c1",
          },
        }),
      ),
    );
  });
  it("shows an inferred role as a guess beside the confirmed role", () => {
    const q = qualification({
      facts: DIMENSIONS.map((d) =>
        d === "champion"
          ? fact(d, {
              status: "hypothesised",
              value: {
                name: "Sam Example",
                role: "Integration lead",
                inferredRole: "Likely sponsor",
              },
            })
          : fact(d),
      ),
    });
    mount(["qualification.read"], q);
    expect(
      screen.getByText(/Sam Example, Integration lead \(inferred role, a guess: Likely sponsor\)/),
    ).toBeTruthy();
  });
});

describe("a named person with no contact (T085)", () => {
  const person = (value: Record<string, unknown>) =>
    qualification({
      facts: DIMENSIONS.map((d) =>
        d === "champion" ? fact(d, { status: "hypothesised", value: value as never }) : fact(d),
      ),
    });
  it("tells the lead that no contact is linked and the name and role are kept as typed", () => {
    mount(["qualification.read"], person({ name: "Sam Example", role: "Lead" }));
    const card = screen.getByRole("article", { name: "Champion" });
    expect(
      within(card).getByText(/No contact is linked; the name and role are kept as typed/),
    ).toBeTruthy();
  });
  it("says nothing of the kind when a contact is linked, or for a fact that names no person", () => {
    mount(["qualification.read"], person({ name: "Sam Example", role: "Lead", contactId: "c1" }));
    expect(screen.queryByText(/No contact is linked/)).toBeNull();
    cleanup();
    mount(["qualification.read"]);
    expect(screen.queryByText(/No contact is linked/)).toBeNull();
  });
});
