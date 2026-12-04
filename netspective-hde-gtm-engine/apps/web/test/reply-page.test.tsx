// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ReplyPage } from "../src/app/replies/[id]/reply-page.js";
import { CatalogueApiError } from "../src/lib/catalogue-http.js";
import { draft, fakeRepliesApi, reply } from "./replies-fakes.js";

// Feature 010 task T053.
afterEach(cleanup);
const ALL = ["replies.read", "replies.triage", "buyer_statements.confirm", "replies.approve"];

describe("one reply", () => {
  it("shows the new text, the match, the suggestion and its notes, and no controls to a reader", async () => {
    render(<ReplyPage id="r1" permissions={["replies.read"]} api={fakeRepliesApi()} />);
    expect(await screen.findByText(/Could we book a session next month/)).toBeTruthy();
    expect(screen.getByText("Matched by the email thread")).toBeTruthy();
    expect(screen.getByText(/Suggested: Interested \(medium confidence\)/)).toBeTruthy();
    expect(screen.getByText(/1 statement\(s\) dropped/)).toBeTruthy();
    expect(
      screen.getByText(/“Our integration lead Sam Pilot owns the rejection review”/),
    ).toBeTruthy();
    for (const name of ["Ask the assistant", "Save category", "Confirm", "Mark read"]) {
      expect(screen.queryByRole("button", { name })).toBeNull();
    }
  });

  it("never shows a held reply's text and offers no assistant", async () => {
    const api = fakeRepliesApi({
      get: vi
        .fn()
        .mockResolvedValue(
          reply({ hold: "held_phi", newText: null, subject: null, analyses: [], extracts: [] }),
        ),
    });
    render(<ReplyPage id="r1" permissions={ALL} api={api} />);
    expect(
      await screen.findByText(/Held: this reply may contain patient information/),
    ).toBeTruthy();
    expect(screen.queryByText(/Could we book/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Ask the assistant" })).toBeNull();
    expect(screen.getByRole("button", { name: "Save category" })).toBeTruthy();
  });

  it("lets a triager set a category, shows the assistant's notice when it is off, and confirms an opt-out", async () => {
    const api = fakeRepliesApi({
      get: vi.fn().mockResolvedValue(reply({ optOutReview: "pending" })),
      classify: vi
        .fn()
        .mockRejectedValueOnce(new CatalogueApiError(503, ["ai_unavailable", "off"]))
        .mockResolvedValue(reply()),
    });
    render(<ReplyPage id="r1" permissions={ALL} api={api} />);
    fireEvent.click(await screen.findByRole("button", { name: "Ask the assistant" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/No suggestion is available/);
    fireEvent.change(screen.getByLabelText("Set category"), { target: { value: "question" } });
    fireEvent.click(screen.getByRole("button", { name: "Save category" }));
    await waitFor(() => expect(api.classify).toHaveBeenLastCalledWith("r1", "question"));
    fireEvent.click(screen.getByRole("button", { name: "Confirm opt-out" }));
    await waitFor(() => expect(api.decideOptOut).toHaveBeenCalledWith("r1", "confirm"));
  });

  it("confirms a reworded statement, warns on patient-like text, and rejects with a reason", async () => {
    const api = fakeRepliesApi();
    render(<ReplyPage id="r1" permissions={ALL} api={api} />);
    const wording = await screen.findByLabelText("Wording");
    fireEvent.change(wording, { target: { value: "MRN: 1234567 Sam leads it" } });
    expect(screen.getByRole("note").textContent).toMatch(/patient/);
    fireEvent.change(wording, { target: { value: "Sam Pilot leads the rejection review" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    await waitFor(() =>
      expect(api.decideExtract).toHaveBeenCalledWith("ex1", {
        decision: "confirm",
        text: "Sam Pilot leads the rejection review",
      }),
    );
    fireEvent.change(screen.getByLabelText("Reason to reject"), { target: { value: "Too vague" } });
    fireEvent.click(screen.getByRole("button", { name: "Reject" }));
    await waitFor(() =>
      expect(api.decideExtract).toHaveBeenLastCalledWith("ex1", {
        decision: "reject",
        reason: "Too vague",
      }),
    );
  });

  it("drafts by hand, then approves and sends for a holder of replies.approve, showing a refusal", async () => {
    const api = fakeRepliesApi({
      get: vi.fn().mockResolvedValue(reply({ draftId: "d1" })),
      getDraft: vi.fn().mockResolvedValue(draft()),
      sendDraft: vi
        .fn()
        .mockRejectedValue(new CatalogueApiError(409, ["contact_not_contactable", "unsubscribed"])),
    });
    render(<ReplyPage id="r1" permissions={ALL} api={api} />);
    fireEvent.click(await screen.findByRole("button", { name: "Approve this version" }));
    await waitFor(() => expect(api.approveDraft).toHaveBeenCalledWith("d1", 1));
    fireEvent.click(await screen.findByRole("button", { name: "Send" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/may no longer be contacted/);

    cleanup();
    const api2 = fakeRepliesApi();
    render(<ReplyPage id="r1" permissions={["replies.read", "replies.triage"]} api={api2} />);
    fireEvent.change(await screen.findByLabelText(/Write the answer/), {
      target: { value: "Rejection review is where onboarding slows.\n\nWould a session help?" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
    await waitFor(() =>
      expect(api2.createDraft).toHaveBeenCalledWith("r1", [
        { id: "s1", kind: "substantive", text: "Rejection review is where onboarding slows." },
        { id: "s2", kind: "substantive", text: "Would a session help?" },
      ]),
    );
    expect(screen.queryByRole("button", { name: "Approve this version" })).toBeNull();
  });

  it("offers no draft for an out-of-office reply", async () => {
    const api = fakeRepliesApi({
      get: vi.fn().mockResolvedValue(
        reply({
          analyses: [{ ...reply().analyses[0]!, category: "out_of_office" }],
        }),
      ),
    });
    render(<ReplyPage id="r1" permissions={ALL} api={api} />);
    expect(await screen.findByText(/A draft is offered only for/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Save draft" })).toBeNull();
  });
});
