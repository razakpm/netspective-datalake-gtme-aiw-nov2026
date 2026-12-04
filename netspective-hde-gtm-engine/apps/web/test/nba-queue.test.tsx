// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NbaQueue } from "../src/app/next-best-actions/nba-queue.js";
import { CatalogueApiError } from "../src/lib/catalogue-http.js";
import { ACTION, fakeIntentApi } from "./intent-fakes.js";

// Feature 011 task T047.
afterEach(cleanup);
const DECIDER = ["intent.read", "intent.decide"];

describe("the next best action queue", () => {
  it("lists actions with urgency, confidence, review date and score, and filters", async () => {
    const api = fakeIntentApi();
    render(<NbaQueue permissions={DECIDER} api={api} />);
    const item = await screen.findByRole("listitem");
    expect(item.textContent).toMatch(
      /Northvale HIE · Invite to Offer 1 · normal urgency · medium confidence · review by 2026-12-18 · score 63/,
    );
    fireEvent.change(screen.getByLabelText("Urgency"), { target: { value: "high" } });
    await waitFor(() => expect(api.queue).toHaveBeenLastCalledWith({ urgency: "high" }));
    fireEvent.change(screen.getByLabelText("Sort"), { target: { value: "review_at" } });
    await waitFor(() =>
      expect(api.queue).toHaveBeenLastCalledWith({ urgency: "high", sort: "review_at" }),
    );
  });
  it("accepts, rejects with a reason and snoozes", async () => {
    const api = fakeIntentApi();
    render(<NbaQueue permissions={DECIDER} api={api} />);
    fireEvent.click(await screen.findByRole("button", { name: "Accept" }));
    await waitFor(() => expect(api.decide).toHaveBeenCalledWith("nba-1", { decision: "accept" }));
    fireEvent.click(screen.getByRole("button", { name: "Reject" }));
    fireEvent.change(screen.getByLabelText("Reason"), { target: { value: "not_a_fit" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirm rejection" }));
    await waitFor(() =>
      expect(api.decide).toHaveBeenLastCalledWith("nba-1", {
        decision: "reject",
        reasonCode: "not_a_fit",
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Snooze" }));
    fireEvent.change(screen.getByLabelText("Snooze until"), { target: { value: "2026-12-14" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirm snooze" }));
    await waitFor(() =>
      expect(api.decide).toHaveBeenLastCalledWith("nba-1", {
        decision: "snooze",
        snoozedUntil: "2026-12-14",
      }),
    );
  });
  it("shows no controls to a reader, and needs approval for an action that requires it", async () => {
    render(<NbaQueue permissions={["intent.read"]} api={fakeIntentApi()} />);
    await screen.findByRole("listitem");
    expect(screen.queryByRole("button", { name: "Accept" })).toBeNull();
    cleanup();
    render(
      <NbaQueue
        permissions={DECIDER}
        api={fakeIntentApi({
          queue: vi.fn().mockResolvedValue({
            items: [{ ...ACTION, action: "prepare_paid_scope", approval: "approve" }],
          }),
        })}
      />,
    );
    expect(await screen.findByText("Needs approval by a service lead.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Accept" })).toBeNull();
  });
  it("shows flags, empty and error states, and the refusal reason", async () => {
    render(
      <NbaQueue
        permissions={DECIDER}
        api={fakeIntentApi({
          queue: vi.fn().mockResolvedValue({
            items: [{ ...ACTION, state: "accepted", noLongerAllowed: "target_not_contactable" }],
          }),
        })}
      />,
    );
    expect((await screen.findByRole("listitem")).textContent).toMatch(
      /no longer allowed \(target not contactable\)/,
    );
    cleanup();
    render(
      <NbaQueue
        permissions={DECIDER}
        api={fakeIntentApi({ queue: vi.fn().mockResolvedValue({ items: [] }) })}
      />,
    );
    expect(await screen.findByText("No actions match.")).toBeTruthy();
    cleanup();
    render(
      <NbaQueue
        permissions={DECIDER}
        api={fakeIntentApi({ queue: vi.fn().mockRejectedValue(new CatalogueApiError(403, [])) })}
      />,
    );
    expect((await screen.findByRole("alert")).textContent).toMatch(/permission/);
    cleanup();
    const api = fakeIntentApi({
      decide: vi.fn().mockRejectedValue(new CatalogueApiError(400, ["snooze_too_far"])),
    });
    render(<NbaQueue permissions={DECIDER} api={api} />);
    fireEvent.click(await screen.findByRole("button", { name: "Snooze" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm snooze" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Snooze for at most 30 days.");
  });
});
