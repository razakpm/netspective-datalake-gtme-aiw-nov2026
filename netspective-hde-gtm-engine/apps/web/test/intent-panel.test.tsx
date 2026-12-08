// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { IntentPanel } from "../src/app/accounts/[id]/workspace/intent-panel.js";
import { ACTION, fakeIntentApi, INTENT } from "./intent-fakes.js";

// Feature 011 task T048.
afterEach(cleanup);

describe("the intent panel", () => {
  it("shows the assessment with statuses and references, and the action with its four answers", async () => {
    render(
      <IntentPanel accountId="acc-northvale" permissions={["intent.read"]} api={fakeIntentApi()} />,
    );
    expect(
      await screen.findByText(/Confidence medium · stage problem suspected · version 2/),
    ).toBeTruthy();
    // Each dimension carries exactly one evidence badge in words, and its references stay readable.
    expect(
      screen.getAllByRole("button", {
        name: "Evidence status: Unconfirmed, derived interpretation",
      }).length,
    ).toBeGreaterThan(0);
    expect(screen.getByText(/icp_assessment:icp-1/)).toBeTruthy();
    expect(
      screen.getAllByRole("button", { name: "Evidence status: Unconfirmed, no status stored" })
        .length,
    ).toBeGreaterThan(0);
    expect(screen.getByRole("heading", { name: "Invite to Offer 1" })).toBeTruthy();
    for (const t of ["Why this", "Why now", "Why this person", "What would change it"])
      expect(screen.getByText(t)).toBeTruthy();
    expect(screen.getByText("Supporting evidence: hypothesis:h-1")).toBeTruthy();
    expect(screen.getByText("Contradictory evidence: signal:s-contra")).toBeTruthy();
    expect(screen.getByLabelText("Removed actions").textContent).toContain(
      "Invite to Offer 6: icp offer mismatch",
    );
    expect(screen.getByLabelText("Alternatives").textContent).toContain("Offer Offer 5");
    expect(screen.queryByRole("button", { name: "Accept" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Re-evaluate now" })).toBeNull();
  });
  it("lets a decider decide and re-evaluate, and shows a PHI warning on notes", async () => {
    const api = fakeIntentApi();
    render(
      <IntentPanel
        accountId="acc-northvale"
        permissions={["intent.read", "intent.decide"]}
        api={api}
      />,
    );
    fireEvent.click(await screen.findByRole("button", { name: "Reject" }));
    fireEvent.change(screen.getByLabelText("Notes (optional)"), {
      target: { value: "MRN: 00123456" },
    });
    expect(screen.getByRole("note")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Re-evaluate now" }));
    await waitFor(() => expect(api.evaluate).toHaveBeenCalledWith("acc-northvale"));
  });
  it("shows an accepted action that is no longer allowed, the history and the not-evaluated state", async () => {
    const flagged = {
      ...ACTION,
      id: "nba-0",
      state: "accepted" as const,
      noLongerAllowed: "target_not_contactable",
    };
    render(
      <IntentPanel
        accountId="acc-northvale"
        permissions={["intent.read"]}
        api={fakeIntentApi({
          accountIntent: vi.fn().mockResolvedValue({ ...INTENT, lastDecided: flagged }),
          history: vi.fn().mockResolvedValue({
            assessments: [],
            actions: [
              {
                ...flagged,
                decisions: [
                  {
                    decision: "accept",
                    reasonCode: null,
                    notes: null,
                    ownerUserId: "u1",
                    dueOn: null,
                    snoozedUntil: null,
                    decidedBy: "operator-1",
                    decidedAt: "2026-12-04T10:00:00.000Z",
                  },
                ],
              },
            ],
          }),
        })}
      />,
    );
    expect((await screen.findByRole("status")).textContent).toMatch(
      /is no longer allowed \(target not contactable\)/,
    );
    expect(screen.getByLabelText("Intent history").textContent).toMatch(
      /accepted · accept by operator-1/,
    );
    cleanup();
    render(
      <IntentPanel
        accountId="a"
        permissions={["intent.read"]}
        api={fakeIntentApi({
          accountIntent: vi
            .fn()
            .mockResolvedValue({ accountId: "a", assessment: null, action: null }),
          history: vi.fn().mockResolvedValue({ assessments: [], actions: [] }),
        })}
      />,
    );
    expect(await screen.findByText("Not evaluated yet.")).toBeTruthy();
  });
});
