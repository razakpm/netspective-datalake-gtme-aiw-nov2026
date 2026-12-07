// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ExperimentList } from "../src/app/experiments/experiment-list.js";
import { ExperimentView } from "../src/app/experiments/experiment-view.js";
import { CatalogueApiError } from "../src/lib/catalogue-http.js";
import { EXPERIMENT, EXPERIMENT_MET, fakePipelineApi } from "./pipeline-fakes.js";

// Feature 012 task T054.
afterEach(cleanup);
const READER = ["experiments.read"];
const MANAGER = ["experiments.read", "experiments.manage"];
const LEAD = [...MANAGER, "experiments.decide"];
const ID = "experiment-offer1-two-week-validation";

describe("the experiment list", () => {
  it("lists experiments with their state and a link", async () => {
    render(<ExperimentList api={fakePipelineApi()} />);
    const link = await screen.findByRole("link", { name: "Offer 1 two-week validation" });
    expect(link.getAttribute("href")).toBe(`/experiments/${EXPERIMENT.id}`);
    expect(link.parentElement?.textContent).toMatch(/running · 2026-12-01 to 2026-12-15/);
  });
});

describe("one experiment", () => {
  it("shows the phases, the targets and criteria labelled hypothesis, and the script placeholder", async () => {
    render(<ExperimentView id={ID} permissions={READER} api={fakePipelineApi()} />);
    const design = await screen.findByRole("region", { name: "Design" });
    expect(within(design).getByText(/Prepare the cohort and the script: days 1 to 3/)).toBeTruthy();
    expect(within(design).getByText(/Contacts: 15 to 20 \(hypothesis\)/)).toBeTruthy();
    expect(within(design).getByText(/Sessions: 5 to 6 \(hypothesis\)/)).toBeTruthy();
    expect(
      within(design).getByText(/Interview script: Buyer Review question set — input required/),
    ).toBeTruthy();
  });
  it("shows each criterion as met, not met or incomplete with the records counted and the records missing", async () => {
    render(<ExperimentView id={ID} permissions={READER} api={fakePipelineApi()} />);
    const evaluation = await screen.findByRole("region", { name: "Evaluation" });
    const items = within(evaluation)
      .getAllByRole("listitem")
      .map((i) => i.textContent);
    expect(items[0]).toMatch(
      /Sessions held: not met \(4 of 5, hypothesis\).*counted: w1, w2, w3, w4/,
    );
    expect(items[1]).toMatch(/Delay and owner named: incomplete \(3 of 3.*missing records: w4/);
    expect(items[2]).toMatch(/Agree to scoping: met \(2 of 2/);
    expect(evaluation.textContent).toMatch(/Contact attempts 12 of 15 to 20 · sessions booked 5/);
  });
  it("flags a cohort member who cannot be contacted, with the reason", async () => {
    render(<ExperimentView id={ID} permissions={READER} api={fakePipelineApi()} />);
    const cohort = await screen.findByRole("region", { name: "Cohort" });
    expect(within(cohort).getByText(/acc-2 · c-2 · not contactable \(unsubscribed\)/)).toBeTruthy();
    expect(within(cohort).getByText("acc-1 · c-1")).toBeTruthy();
  });
  it("shows no decision form without the restricted right", async () => {
    render(<ExperimentView id={ID} permissions={MANAGER} api={fakePipelineApi()} />);
    await screen.findByRole("region", { name: "Evaluation" });
    expect(screen.queryByRole("region", { name: "Record a decision" })).toBeNull();
    expect(screen.getByRole("region", { name: "Observations" })).toBeTruthy();
  });
  it("disables pass, and says why, until every criterion is met", async () => {
    render(<ExperimentView id={ID} permissions={LEAD} api={fakePipelineApi()} />);
    await screen.findByRole("region", { name: "Record a decision" });
    expect((screen.getByRole("option", { name: "Pass" }) as HTMLOptionElement).disabled).toBe(true);
    expect(screen.getByRole("note").textContent).toMatch(
      /Pass is not available: a criterion is not met\. There is no override/,
    );
    cleanup();
    render(
      <ExperimentView
        id={ID}
        permissions={LEAD}
        api={fakePipelineApi({ getExperiment: vi.fn().mockResolvedValue(EXPERIMENT_MET) })}
      />,
    );
    await screen.findByRole("region", { name: "Record a decision" });
    expect((screen.getByRole("option", { name: "Pass" }) as HTMLOptionElement).disabled).toBe(
      false,
    );
    expect(screen.queryByRole("note")).toBeNull();
  });
  it("says records are missing when a criterion is incomplete and the others are met", async () => {
    const incomplete = {
      ...EXPERIMENT_MET,
      evaluation: {
        ...EXPERIMENT_MET.evaluation,
        criteria: EXPERIMENT_MET.evaluation.criteria.map((c, i) =>
          i === 1 ? { ...c, state: "incomplete" as const, missing: ["w9"] } : c,
        ),
      },
    };
    render(
      <ExperimentView
        id={ID}
        permissions={LEAD}
        api={fakePipelineApi({ getExperiment: vi.fn().mockResolvedValue(incomplete) })}
      />,
    );
    await screen.findByRole("region", { name: "Record a decision" });
    expect(screen.getByRole("note").textContent).toMatch(
      /records needed to count a criterion are missing/,
    );
  });
  it("records a decision with a rationale and a fallback, and needs a date to extend", async () => {
    const api = fakePipelineApi();
    render(<ExperimentView id={ID} permissions={LEAD} api={api} />);
    await screen.findByRole("region", { name: "Record a decision" });
    const button = () =>
      screen.getByRole("button", { name: "Record decision" }) as HTMLButtonElement;
    expect(button().disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Decision"), { target: { value: "fail" } });
    fireEvent.change(screen.getByLabelText("Fallback"), {
      target: { value: "prioritise_offer6_icp2" },
    });
    fireEvent.change(screen.getByLabelText("Rationale"), {
      target: { value: "Only four sessions were held." },
    });
    fireEvent.click(button());
    await waitFor(() =>
      expect(api.decideExperiment).toHaveBeenCalledWith(ID, {
        decision: "fail",
        rationale: "Only four sessions were held.",
        fallback: "prioritise_offer6_icp2",
      }),
    );
    fireEvent.change(screen.getByLabelText("Decision"), { target: { value: "extend" } });
    expect(button().disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("New end date"), { target: { value: "2027-01-10" } });
    fireEvent.click(button());
    await waitFor(() =>
      expect(api.decideExperiment).toHaveBeenLastCalledWith(ID, {
        decision: "extend",
        rationale: "Only four sessions were held.",
        fallback: "prioritise_offer6_icp2",
        newEndsOn: "2027-01-10",
      }),
    );
  });
  it("shows a plain message when the API refuses the decision", async () => {
    const api = fakePipelineApi({
      decideExperiment: vi.fn().mockRejectedValue(new CatalogueApiError(422, ["pass_bar_not_met"])),
    });
    render(<ExperimentView id={ID} permissions={LEAD} api={api} />);
    await screen.findByRole("region", { name: "Record a decision" });
    fireEvent.change(screen.getByLabelText("Rationale"), {
      target: { value: "A reasoned decision here." },
    });
    fireEvent.click(screen.getByRole("button", { name: "Record decision" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/not met/);
  });
  it("hides the decision form once decided, and records a note with the manage right", async () => {
    const api = fakePipelineApi({
      getExperiment: vi.fn().mockResolvedValue({
        ...EXPERIMENT_MET,
        state: "decided",
        decisions: [
          {
            id: "d1",
            decision: "pass",
            rationale: "All criteria met.",
            fallback: null,
            counts: EXPERIMENT_MET.evaluation,
            newEndsOn: null,
            decidedBy: "u1",
            decidedAt: "2026-12-06T09:00:00.000Z",
          },
        ],
      }),
    });
    render(<ExperimentView id={ID} permissions={LEAD} api={api} />);
    expect((await screen.findByRole("region", { name: "Decisions" })).textContent).toMatch(
      /pass · All criteria met\./,
    );
    expect(screen.queryByRole("region", { name: "Record a decision" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Record note" })).toBeNull();
    cleanup();
    const live = fakePipelineApi();
    render(<ExperimentView id={ID} permissions={MANAGER} api={live} />);
    fireEvent.change(await screen.findByLabelText("Note"), {
      target: { value: "Called the account lead." },
    });
    fireEvent.click(screen.getByRole("button", { name: "Record note" }));
    await waitFor(() =>
      expect(live.recordExperimentObservation).toHaveBeenCalledWith(
        ID,
        expect.objectContaining({ kind: "note", text: "Called the account lead." }),
      ),
    );
  });
});
