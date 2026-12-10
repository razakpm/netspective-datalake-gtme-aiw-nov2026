// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { IcpDefinitions } from "../src/app/admin/icps/icp-definitions.js";
import { IcpPanel } from "../src/app/accounts/[id]/workspace/icp-panel.js";
import { ReviewQueue } from "../src/app/review/review-queue.js";
import { StakeholderView } from "../src/app/stakeholders/stakeholder-view.js";
import type { Assessment, IcpApi, IcpDefinition } from "../src/lib/icp-api.js";
import type { ReviewApi, ReviewItem } from "../src/lib/review-api.js";
import { fakeStakeholdersApi } from "./accounts-fakes.js";

// Feature 002 convergence (task T099): the ICP fit panel, the review queue, the ICP definitions screen and the
// contact actions on the stakeholder screen. Synthetic data only.
afterEach(cleanup);

const assessment = (over: Partial<Assessment> = {}): Assessment => ({
  id: "as-1",
  accountId: "acc-1",
  icp: "icp1",
  status: "strong",
  confidence: "high",
  basis: [{ kind: "account_classification", ref: "Organisation type is targeted by icp1" }],
  met: [{ criterionId: "onboarding", label: "Sender onboarding friction", evidenceIds: [] }],
  unmet: [],
  missing: [],
  contradictory: [],
  definitionVersion: 1,
  assessedAt: "2026-12-01T10:00:00.000Z",
  aiSuggestion: null,
  ...over,
});
const definition = (over: Partial<IcpDefinition> = {}): IcpDefinition => ({
  id: "def-1",
  icp: "icp1",
  version: 1,
  state: "active",
  statusLabel: "hypothesis",
  rules: { icp: "icp1" },
  createdAt: "2026-11-01",
  activatedAt: "2026-11-01",
  ...over,
});
const fakeIcpApi = (over: Partial<IcpApi> = {}): IcpApi => ({
  history: vi.fn(async () => ({ items: [assessment()] })),
  assess: vi.fn(async () => ({ items: [assessment()] })),
  setOverride: vi.fn(async () => ({
    accountId: "acc-1",
    action: "grant" as const,
    rationale: "x",
    decidedBy: "u",
    decidedAt: "t",
  })),
  definitions: vi.fn(async () => ({ items: [definition()] })),
  createDefinition: vi.fn(async () => definition({ id: "def-2", version: 2, state: "draft" })),
  activate: vi.fn(async () => definition({ id: "def-2", version: 2 })),
  ...over,
});

describe("the ICP fit panel", () => {
  it("shows the rule result with met criteria, confidence and version, and no controls for a reader", async () => {
    render(<IcpPanel accountId="acc-1" permissions={["icp.read"]} api={fakeIcpApi()} />);
    expect(await screen.findByText(/ICP 1 \(exchange or program operator\): strong/)).toBeTruthy();
    expect(screen.getByText(/Confidence high · definition version 1/)).toBeTruthy();
    expect(screen.getByText("Met: Sender onboarding friction")).toBeTruthy();
    expect(document.querySelectorAll("[data-mutates]")).toHaveLength(0);
  });

  it("labels an AI suggestion as advisory beside the rule result", async () => {
    const api = fakeIcpApi({
      history: async () => ({
        items: [
          assessment({
            status: "possible",
            aiSuggestion: {
              label: "AI-generated, advisory",
              suggestedStatus: "strong",
              rationale: "Synthetic rationale",
            },
          }),
        ],
      }),
    });
    render(<IcpPanel accountId="acc-1" permissions={["icp.read"]} api={api} />);
    expect(await screen.findByText(/AI-generated, advisory: suggests strong/)).toBeTruthy();
    expect(screen.getByText(/: possible$/)).toBeTruthy();
  });

  it("offers the override to an administrator only when the account is excluded", async () => {
    const api = fakeIcpApi({
      history: async () => ({ items: [assessment({ status: "excluded" })] }),
    });
    render(<IcpPanel accountId="acc-1" permissions={["icp.read", "icp.override"]} api={api} />);
    fireEvent.change(await screen.findByLabelText("Exclusion override rationale"), {
      target: { value: "Approved exception for a partnership" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Grant override" }));
    await waitFor(() =>
      expect(api.setOverride).toHaveBeenCalledWith(
        "acc-1",
        "grant",
        "Approved exception for a partnership",
      ),
    );
  });
});

describe("the review queue", () => {
  const merge: ReviewItem = {
    id: "ri-1",
    kind: "merge_candidate",
    state: "open",
    reasonCodes: ["domain_match"],
    score: 1,
    subjectA: { id: "a", name: "Northvale HIE", orgType: "health_information_exchange" },
    subjectB: { id: "b", name: "Northvale Exchange", orgType: "health_information_exchange" },
    proposedValues: null,
    proposedAt: "2026-12-01T00:00:00.000Z",
  };
  const fakeReview = (): ReviewApi => ({
    open: vi.fn(async () => ({ items: [merge] })),
    item: vi.fn(async () => merge),
    decide: vi.fn(async () => ({ ...merge, state: "merged" as const })),
  });

  it("shows both accounts side by side and merges with a reason and a survivor", async () => {
    const api = fakeReview();
    render(<ReviewQueue permissions={["accounts.read", "review.decide"]} api={api} />);
    fireEvent.click(await screen.findByRole("button", { name: "Review" }));
    expect(await screen.findByText("Northvale Exchange")).toBeTruthy();
    expect(screen.getByText("Northvale HIE")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Reason"), { target: { value: "Same exchange" } });
    fireEvent.click(screen.getByRole("button", { name: "Merge" }));
    await waitFor(() =>
      expect(api.decide).toHaveBeenCalledWith("ri-1", "merge", "Same exchange", {
        survivorId: "a",
        fieldChoices: {},
      }),
    );
  });

  it("has no decision control without review.decide", async () => {
    render(<ReviewQueue permissions={["accounts.read"]} api={fakeReview()} />);
    fireEvent.click(await screen.findByRole("button", { name: "Review" }));
    await screen.findByText("Northvale Exchange");
    expect(document.querySelectorAll("[data-mutates]")).toHaveLength(0);
  });
});

describe("ICP definitions", () => {
  it("saves an edit as a new draft and activates a draft", async () => {
    const api = fakeIcpApi({
      definitions: vi.fn(async () => ({
        items: [definition({ id: "def-2", version: 2, state: "draft" }), definition()],
      })),
    });
    render(<IcpDefinitions permissions={["icp.read", "icp.manage"]} api={api} />);
    fireEvent.click((await screen.findAllByRole("button", { name: "Edit as new draft" }))[1]!);
    fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
    await waitFor(() => expect(api.createDefinition).toHaveBeenCalledWith("icp1", { icp: "icp1" }));
    fireEvent.click(await screen.findByRole("button", { name: "Activate" }));
    await waitFor(() => expect(api.activate).toHaveBeenCalledWith("def-2"));
  });

  it("is read-only without icp.manage", async () => {
    render(<IcpDefinitions permissions={["icp.read"]} api={fakeIcpApi()} />);
    await screen.findByText("hypothesis");
    expect(document.querySelectorAll("[data-mutates]")).toHaveLength(0);
  });
});

describe("contact actions on the stakeholder screen", () => {
  it("records a do-not-contact with a reason, and erases only with contacts.erase", async () => {
    const suppress = vi.fn(async () => ({ id: "s-1" }));
    const api = { ...fakeStakeholdersApi(), suppress };
    const { unmount } = render(
      <StakeholderView permissions={["contacts.read", "contacts.edit"]} api={api} />,
    );
    fireEvent.click(await screen.findByRole("button", { name: "Do not contact Alex Interop" }));
    fireEvent.change(screen.getByLabelText("Reason"), { target: { value: "Asked by email" } });
    fireEvent.click(screen.getByRole("button", { name: "Record suppression" }));
    await waitFor(() =>
      expect(suppress).toHaveBeenCalledWith(expect.any(String), "Asked by email"),
    );
    expect(screen.queryByRole("button", { name: /^Erase / })).toBeNull();
    unmount();
    render(
      <StakeholderView
        permissions={["contacts.read", "contacts.erase"]}
        api={fakeStakeholdersApi()}
      />,
    );
    expect(await screen.findByRole("button", { name: "Erase Alex Interop" })).toBeTruthy();
  });
});
