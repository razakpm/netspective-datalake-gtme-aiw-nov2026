// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { StakeholderView } from "../src/app/stakeholders/stakeholder-view.js";
import { contact, fakeStakeholdersApi, relationship } from "./accounts-fakes.js";

afterEach(cleanup);

describe("the stakeholder workspace", () => {
  it("lists people with inferred and confirmed roles, and an inferred role is never Buyer-confirmed", async () => {
    render(<StakeholderView permissions={["contacts.read"]} api={fakeStakeholdersApi()} />);
    const row = (await screen.findByText("Alex Interop")).closest("tr")!;
    expect(within(row).getByText("interoperability director")).toBeTruthy();
    expect(
      within(row).getByLabelText("Evidence status: Unconfirmed, derived interpretation"),
    ).toBeTruthy();
    expect(within(row).queryByLabelText(/Buyer-confirmed/)).toBeNull();
  });

  it("shows Buyer-confirmed only for a confirmed authority with a confirmed role", async () => {
    const api = fakeStakeholdersApi({
      list: async () => ({
        items: [
          contact({
            relationships: [
              relationship({ roleConfirmed: "champion", authorityStatus: "confirmed" }),
            ],
          }),
        ],
      }),
    });
    render(<StakeholderView permissions={["contacts.read"]} api={api} />);
    expect(await screen.findByLabelText("Evidence status: Buyer-confirmed")).toBeTruthy();
  });

  it("has no edit control without the rights (absent, not disabled)", async () => {
    render(<StakeholderView permissions={["contacts.read"]} api={fakeStakeholdersApi()} />);
    await screen.findByText("Alex Interop");
    expect(screen.queryByRole("button", { name: /Confirm role/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Record evidence/ })).toBeNull();
    expect(document.querySelectorAll("[data-mutates]")).toHaveLength(0);
  });

  it("confirms a role with stakeholders.edit", async () => {
    const api = fakeStakeholdersApi();
    render(<StakeholderView permissions={["contacts.read", "stakeholders.edit"]} api={api} />);
    fireEvent.click(await screen.findByRole("button", { name: "Confirm role for Alex Interop" }));
    fireEvent.change(screen.getByLabelText("Role"), { target: { value: "champion" } });
    fireEvent.click(screen.getByRole("button", { name: "Save role" }));
    await waitFor(() =>
      expect(api.setRoles).toHaveBeenCalledWith("rel-1", {
        roleConfirmed: "champion",
      }),
    );
    expect(await screen.findByText("Role confirmed for Alex Interop.")).toBeTruthy();
  });

  it("records evidence with evidence.record", async () => {
    const api = fakeStakeholdersApi();
    render(<StakeholderView permissions={["contacts.read", "evidence.record"]} api={api} />);
    fireEvent.click(
      await screen.findByRole("button", { name: "Record evidence for Alex Interop" }),
    );
    fireEvent.change(screen.getByLabelText("What was seen"), {
      target: { value: "Said onboarding is slow" },
    });
    fireEvent.change(screen.getByLabelText("Where (a reference)"), {
      target: { value: "call notes" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save evidence" }));
    await waitFor(() =>
      expect(api.recordEvidence).toHaveBeenCalledWith(
        expect.objectContaining({
          accountId: "acc-1",
          contactId: "c-1",
          what: "Said onboarding is slow",
          status: "observed",
        }),
      ),
    );
    // the new evidence is linked to the person's relationship
    await waitFor(() =>
      expect(api.setRoles).toHaveBeenCalledWith(
        "rel-1",
        expect.objectContaining({ evidenceIds: expect.any(Array) }),
      ),
    );
  });

  it("explains a refused confirmation in plain words", async () => {
    const { CatalogueApiError } = await import("../src/lib/catalogue-http.js");
    const api = fakeStakeholdersApi({
      setRoles: async () => {
        throw new CatalogueApiError(422, []);
      },
    });
    render(<StakeholderView permissions={["contacts.read", "stakeholders.edit"]} api={api} />);
    fireEvent.click(await screen.findByRole("button", { name: "Confirm role for Alex Interop" }));
    fireEvent.click(screen.getByRole("button", { name: "Save role" }));
    expect(await screen.findByText("Please check the details and try again.")).toBeTruthy();
  });

  it("marks a suppressed person and scopes to an account", async () => {
    const api = fakeStakeholdersApi({
      list: async () => ({
        items: [
          contact({ suppressed: true }),
          contact({
            id: "c-2",
            fullName: "Other Org Person",
            relationships: [relationship({ id: "rel-2", accountId: "acc-9" })],
          }),
        ],
      }),
    });
    render(<StakeholderView accountId="acc-1" permissions={["contacts.read"]} api={api} />);
    expect(await screen.findByText(/suppressed: no contact/)).toBeTruthy();
    expect(screen.queryByText("Other Org Person")).toBeNull();
  });
});
