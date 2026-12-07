// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { OpportunityView } from "../src/app/pipeline/opportunity-view.js";
import { CatalogueApiError } from "../src/lib/catalogue-http.js";
import { DETAIL, VALUE, fakePipelineApi } from "./pipeline-fakes.js";

// Feature 012 task T053.
afterEach(cleanup);
const READER = ["opportunities.read"];
const EDITOR = ["opportunities.read", "opportunities.edit"];
const LEAD = [...EDITOR, "opportunities.value.read", "opportunities.value.record"];

describe("one opportunity", () => {
  it("shows the stage history with how and by whom, the qualification events, outcomes and feedback", async () => {
    render(<OpportunityView id="opp-1" permissions={READER} api={fakePipelineApi()} />);
    const history = await screen.findByRole("region", { name: "Stage history" });
    const rows = within(history).getAllByRole("row").slice(1);
    expect(rows).toHaveLength(3);
    expect(rows[1]!.textContent).toMatch(/inferred from a later stage.*System/);
    expect(rows[2]!.textContent).toMatch(/by a person.*A person.*progress/);
    expect(screen.getByText(/funding path: unknown → confirmed/)).toBeTruthy();
    expect(screen.getByText(/The session ran over time\. \(observed\)/)).toBeTruthy();
    expect(screen.getByRole("note").textContent).toMatch(/did not move back/);
  });
  it("hides every control from a reader", async () => {
    render(<OpportunityView id="opp-1" permissions={READER} api={fakePipelineApi()} />);
    await screen.findByRole("region", { name: "Stage history" });
    expect(screen.queryByRole("region", { name: "Move" })).toBeNull();
    expect(screen.queryByRole("region", { name: "Record feedback" })).toBeNull();
    expect(screen.queryByRole("region", { name: "Record a buyer-confirmed value" })).toBeNull();
  });
  it("moves forward with a reason from the list, and closes with the outcome fields", async () => {
    const api = fakePipelineApi();
    render(<OpportunityView id="opp-1" permissions={EDITOR} api={api} />);
    await screen.findByRole("region", { name: "Move" });
    const button = () => screen.getByRole("button", { name: /Move|Close and record/ });
    expect((button() as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Move to"), { target: { value: "scoping" } });
    expect(
      within(screen.getByLabelText("Reason"))
        .getAllByRole("option")
        .map((o) => o.textContent),
    ).toEqual(["Choose a reason", "progress", "buyer confirmed", "other"]);
    fireEvent.change(screen.getByLabelText("Reason"), { target: { value: "progress" } });
    fireEvent.click(button());
    await waitFor(() =>
      expect(api.moveOpportunityStage).toHaveBeenCalledWith("opp-1", {
        to: "scoping",
        reasonCode: "progress",
      }),
    );

    fireEvent.change(screen.getByLabelText("Move to"), { target: { value: "deferred" } });
    expect(
      within(screen.getByLabelText("Reason"))
        .getAllByRole("option")
        .map((o) => o.textContent),
    ).toContain("no economic buyer");
    fireEvent.change(screen.getByLabelText("Reason"), { target: { value: "no_economic_buyer" } });
    fireEvent.change(screen.getByLabelText("Revisit on"), { target: { value: "2027-01-15" } });
    fireEvent.click(screen.getByRole("button", { name: "Close and record the outcome" }));
    await waitFor(() =>
      expect(api.moveOpportunityStage).toHaveBeenLastCalledWith("opp-1", {
        to: "deferred",
        reasonCode: "no_economic_buyer",
        outcome: { revisitOn: "2027-01-15" },
      }),
    );
  });
  it("offers backward reasons when moving back, and shows a plain message for a refusal", async () => {
    const api = fakePipelineApi({
      moveOpportunityStage: vi.fn().mockRejectedValue(new CatalogueApiError(422, ["sql_not_met"])),
    });
    render(<OpportunityView id="opp-1" permissions={EDITOR} api={api} />);
    await screen.findByRole("region", { name: "Move" });
    fireEvent.change(screen.getByLabelText("Move to"), { target: { value: "engaged" } });
    expect(
      within(screen.getByLabelText("Reason"))
        .getAllByRole("option")
        .map((o) => o.textContent),
    ).toEqual(["Choose a reason", "correction", "buyer regressed", "other"]);
    fireEvent.change(screen.getByLabelText("Move to"), { target: { value: "qualified" } });
    fireEvent.change(screen.getByLabelText("Reason"), { target: { value: "progress" } });
    fireEvent.click(screen.getByRole("button", { name: "Move" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/SQL rule/);
  });
  it("shows no move controls once closed", async () => {
    render(
      <OpportunityView
        id="opp-1"
        permissions={EDITOR}
        api={fakePipelineApi({
          getOpportunity: vi.fn().mockResolvedValue({ ...DETAIL, state: "closed", stage: "lost" }),
        })}
      />,
    );
    await screen.findByRole("region", { name: "Stage history" });
    expect(screen.queryByRole("region", { name: "Move" })).toBeNull();
  });
  it("records feedback and a correction of the closing outcome", async () => {
    const closed = {
      ...DETAIL,
      state: "closed" as const,
      stage: "lost" as const,
      outcomes: [
        {
          id: "out-1",
          opportunityId: "opp-1",
          result: "lost" as const,
          reasonCode: "timing",
          notes: null,
          offerKey: null,
          paidTypeKey: null,
          hypotheses: [],
          revisitOn: null,
          correctsId: null,
          correctionReason: null,
          recordedBy: "u1",
          recordedAt: "2026-12-05T09:00:00.000Z",
        },
      ],
    };
    const api = fakePipelineApi({ getOpportunity: vi.fn().mockResolvedValue(closed) });
    render(<OpportunityView id="opp-1" permissions={EDITOR} api={api} />);
    fireEvent.change(await screen.findByRole("textbox", { name: "Feedback" }), {
      target: { value: "Shorter sessions please." },
    });
    fireEvent.click(screen.getByRole("button", { name: "Record feedback" }));
    await waitFor(() =>
      expect(api.recordFeedback).toHaveBeenCalledWith(
        "opp-1",
        expect.objectContaining({
          source: "internal_observation",
          summary: "Shorter sessions please.",
        }),
      ),
    );
    fireEvent.change(screen.getByLabelText("Why it is being corrected"), {
      target: { value: "The reason was wrong." },
    });
    fireEvent.click(screen.getByRole("button", { name: "Record correction" }));
    await waitFor(() =>
      expect(api.correctOutcome).toHaveBeenCalledWith("opp-1", {
        correctsId: "out-1",
        correctionReason: "The reason was wrong.",
      }),
    );
  });
});

describe("the commercial value", () => {
  it("is shown only to people who may see it, with its evidence", async () => {
    const withValue = fakePipelineApi({
      getOpportunity: vi.fn().mockResolvedValue({ ...DETAIL, value: VALUE }),
    });
    render(<OpportunityView id="opp-1" permissions={LEAD} api={withValue} />);
    expect(
      (await screen.findByRole("region", { name: "Buyer-confirmed value" })).textContent,
    ).toMatch(/4500000 USD.*buyer_statement s1/);
    cleanup();
    // The API leaves the value out for someone without the right; the screen shows nothing either way.
    render(<OpportunityView id="opp-1" permissions={EDITOR} api={withValue} />);
    await screen.findByRole("region", { name: "Stage history" });
    expect(screen.queryByRole("region", { name: "Buyer-confirmed value" })).toBeNull();
    expect(document.body.textContent).not.toMatch(/4500000/);
  });
  it("is recorded only with the restricted right, as an amount with a buyer statement", async () => {
    const api = fakePipelineApi();
    render(<OpportunityView id="opp-1" permissions={LEAD} api={api} />);
    await screen.findByRole("region", { name: "Record a buyer-confirmed value" });
    const record = () => screen.getByRole("button", { name: "Record value" }) as HTMLButtonElement;
    expect(record().disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Amount (minor units)"), {
      target: { value: "2500000" },
    });
    fireEvent.change(screen.getByLabelText("Buyer statement"), { target: { value: "sig-1" } });
    fireEvent.click(record());
    await waitFor(() =>
      expect(api.recordOpportunityValue).toHaveBeenCalledWith("opp-1", {
        amountMinor: 2_500_000,
        currency: "USD",
        evidence: { kind: "buyer_statement", id: "sig-1" },
      }),
    );
    cleanup();
    render(<OpportunityView id="opp-1" permissions={EDITOR} api={fakePipelineApi()} />);
    await screen.findByRole("region", { name: "Stage history" });
    expect(screen.queryByRole("region", { name: "Record a buyer-confirmed value" })).toBeNull();
  });
  it("never shows a forecast or probability", async () => {
    render(<OpportunityView id="opp-1" permissions={LEAD} api={fakePipelineApi()} />);
    await screen.findByRole("region", { name: "Stage history" });
    expect(document.body.textContent).not.toMatch(/forecast|weighted|probability/i);
  });
});
