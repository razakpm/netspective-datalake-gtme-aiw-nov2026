// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApprovalQueue } from "../src/app/campaigns/approvals/approval-queue.js";
import { campaign, fakeCampaignsApi } from "./content-fakes.js";

// Feature 009 task T076.
afterEach(cleanup);
describe("the approval queue", () => {
  it("lists campaigns awaiting approval with reasons, coverage and the author; approves", async () => {
    const api = fakeCampaignsApi({ list: vi.fn().mockResolvedValue({ items: [campaign()] }) });
    render(
      <ApprovalQueue
        api={api}
        permissions={["campaigns.read", "campaigns.approve"]}
        userId="approver-2"
      />,
    );
    expect(await screen.findByText("First campaign for this offer and ICP")).toBeTruthy();
    expect(screen.getByText(/1 recipient\(s\) covered; 1 excluded \(Unsubscribed\)/)).toBeTruthy();
    expect(screen.getByText("Author: author-1")).toBeTruthy();
    expect(api.list).toHaveBeenCalledWith({ state: "awaiting_approval" });
    fireEvent.click(screen.getByRole("button", { name: "Approve" }));
    await waitFor(() => expect(api.decide).toHaveBeenCalledWith("c1", { decision: "approve" }));
  });
  it("disables both buttons for the author and needs a reason to reject", async () => {
    const api = fakeCampaignsApi({ list: vi.fn().mockResolvedValue({ items: [campaign()] }) });
    render(
      <ApprovalQueue
        api={api}
        permissions={["campaigns.read", "campaigns.approve"]}
        userId="author-1"
      />,
    );
    expect(
      ((await screen.findByRole("button", { name: "Approve" })) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(screen.getByText(/another approver must decide/)).toBeTruthy();
    cleanup();
    render(
      <ApprovalQueue
        api={api}
        permissions={["campaigns.read", "campaigns.approve"]}
        userId="approver-2"
      />,
    );
    const reject = (await screen.findByRole("button", { name: "Reject" })) as HTMLButtonElement;
    expect(reject.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Reason (needed to reject)"), {
      target: { value: "Reads as tracking" },
    });
    fireEvent.click(reject);
    await waitFor(() =>
      expect(api.decide).toHaveBeenCalledWith("c1", {
        decision: "reject",
        reason: "Reads as tracking",
      }),
    );
  });
  it("hides the decision for readers", async () => {
    const api = fakeCampaignsApi({ list: vi.fn().mockResolvedValue({ items: [campaign()] }) });
    render(<ApprovalQueue api={api} permissions={["campaigns.read"]} userId="u" />);
    await screen.findByText("Author: author-1");
    expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
  });
});
