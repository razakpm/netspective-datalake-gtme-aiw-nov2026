// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { QualificationsView } from "../src/app/qualifications/qualifications-view.js";
import { CatalogueApiError } from "../src/lib/catalogue-http.js";
import { fakeQualificationApi, summary } from "./qualification-fakes.js";

// Task T065: the qualification list and the Offer 6 scoping-call panel.
afterEach(cleanup);

describe("the qualification list", () => {
  it("lists qualifications with offer, sales-qualified state and outcome, linking to the workspace", async () => {
    const api = fakeQualificationApi({
      list: vi.fn().mockResolvedValue({
        items: [
          summary({ sqlMet: true, outcome: "defer" }),
          summary({ id: "q2", offerId: "offer-6", accountName: "Riverbend Health" }),
        ],
      }),
    });
    render(<QualificationsView api={api} />);
    const link = await screen.findByRole("link", { name: /Coastal HIE · Offer 1/ });
    expect(link.getAttribute("href")).toBe("/qualifications/q1");
    expect(screen.getByText("Sales-qualified", { selector: "span" })).toBeTruthy();
    expect(screen.getByText(/· Defer/)).toBeTruthy();
    expect(screen.getByText("Not sales-qualified", { selector: "span" })).toBeTruthy();
  });
  it("filters and says when nothing matches", async () => {
    const api = fakeQualificationApi();
    render(<QualificationsView api={api} />);
    expect(await screen.findByText("No qualifications match.")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Offer"), { target: { value: "offer-6" } });
    fireEvent.change(screen.getByLabelText("Sales-qualified"), { target: { value: "false" } });
    fireEvent.change(screen.getByLabelText("Outcome"), { target: { value: "none" } });
    await waitFor(() =>
      expect(api.list).toHaveBeenLastCalledWith({
        offerId: "offer-6",
        sqlMet: "false",
        outcome: "none",
      }),
    );
  });
  it("shows a plain message when the list cannot be read", async () => {
    const api = fakeQualificationApi({
      list: vi.fn().mockRejectedValue(new CatalogueApiError(403)),
    });
    render(<QualificationsView api={api} />);
    expect((await screen.findAllByRole("alert"))[0]?.textContent).toMatch(/permission/);
  });
});

describe("the scoping calls due", () => {
  it("shows due dates, business days overdue and approaching, labels the target a hypothesis, and sends nothing", async () => {
    const api = fakeQualificationApi({
      due: vi.fn().mockResolvedValue({
        targetBusinessDays: 5,
        items: [
          {
            workshopId: "w1",
            accountId: "a1",
            accountName: "Riverbend Health",
            qualificationId: "q2",
            sessionDate: "2026-11-19",
            dueOn: "2026-11-26",
            overdueBusinessDays: 2,
            approaching: false,
          },
          {
            workshopId: "w2",
            accountId: "a2",
            accountName: "Lakeshore HIE",
            qualificationId: null,
            sessionDate: "2026-11-25",
            dueOn: "2026-12-03",
            overdueBusinessDays: 0,
            approaching: true,
          },
        ],
      }),
    });
    render(<QualificationsView api={api} />);
    expect(await screen.findByText(/2 business day\(s\) overdue/)).toBeTruthy();
    expect(screen.getByText(/approaching/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Riverbend Health" }).getAttribute("href")).toBe(
      "/qualifications/q2",
    );
    expect(screen.getByRole("link", { name: "Lakeshore HIE" }).getAttribute("href")).toBe(
      "/workshops/w2",
    );
    expect(screen.getByText(/a hypothesis, not a measured figure/)).toBeTruthy();
    expect(screen.getByText(/Nothing is sent from here/)).toBeTruthy();
  });
  it("says when none are waiting", async () => {
    render(<QualificationsView api={fakeQualificationApi()} />);
    expect(await screen.findByText("No Offer 6 scoping calls are waiting.")).toBeTruthy();
  });
});

describe("the approaching window (feature 008)", () => {
  it("labels the window beside the target as a hypothesis", async () => {
    const api = fakeQualificationApi({
      due: vi.fn().mockResolvedValue({ items: [], targetBusinessDays: 5, approachingDays: 2 }),
    });
    render(<QualificationsView api={api} />);
    expect(
      await screen.findByText(
        /approaching within 2 business day\(s\) of its due date \(also a hypothesis\)/,
      ),
    ).toBeTruthy();
  });
});
