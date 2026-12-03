// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { UnsubscribeForm } from "../src/app/public/unsubscribe/[token]/unsubscribe-form.js";
import { EmailSettings } from "../src/app/settings/email/email-settings.js";
import { fakeCampaignsApi } from "./content-fakes.js";

// Feature 009 task T077.
afterEach(cleanup);
describe("email settings", () => {
  it("shows the status without secrets, saves an identity and proposes a policy", async () => {
    const api = fakeCampaignsApi({
      policies: vi.fn().mockResolvedValue({
        items: [
          {
            id: "p2",
            versionNo: 2,
            coveredJurisdictions: ["CA", "US"],
            rationale: "Add Canada",
            status: "proposed",
            proposedBy: "lead-1",
            proposedAt: "x",
            approvedBy: null,
            approvedAt: null,
          },
        ],
      }),
    });
    render(
      <EmailSettings
        api={api}
        permissions={["email.settings.manage", "email.settings.approve"]}
        userId="lead-1"
      />,
    );
    expect(
      await screen.findByText(/Sending is off · provider fake · sender not verified/),
    ).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/secret|access key/i);
    fireEvent.change(screen.getByLabelText("From name"), { target: { value: "Netspective" } });
    fireEvent.click(screen.getByRole("button", { name: "Save identity" }));
    await waitFor(() => expect(api.saveIdentity).toHaveBeenCalled());
    expect(
      ((await screen.findByRole("button", { name: "Approve version 2" })) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    fireEvent.change(screen.getByLabelText("Rationale"), {
      target: { value: "Add Canada after review" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Propose policy" }));
    await waitFor(() =>
      expect(api.proposePolicy).toHaveBeenCalledWith(
        expect.objectContaining({ coveredJurisdictions: ["US"] }),
      ),
    );
  });
});
describe("the public unsubscribe page", () => {
  it("shows a generic page and confirms with one button, without sign-in", async () => {
    const api = {
      describe: vi.fn().mockResolvedValue({ organisation: "Netspective", message: "Generic" }),
      perform: vi.fn().mockResolvedValue({
        organisation: "Netspective",
        message: "You will not receive further emails from us.",
      }),
    };
    render(<UnsubscribeForm token="tok" api={api} />);
    expect(await screen.findByText("Unsubscribe from Netspective")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Unsubscribe me" }));
    expect((await screen.findByRole("status")).textContent).toMatch(/not receive further emails/);
    expect(api.perform).toHaveBeenCalledWith("tok");
  });
});
