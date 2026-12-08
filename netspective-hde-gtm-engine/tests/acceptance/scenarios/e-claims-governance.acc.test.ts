import { afterEach, describe, expect, it } from "vitest";
import { seedClaim, seedOpportunity } from "../../../apps/api/test-support/content-http-flow.js";
import { count } from "../support/flows.js";
import { owned } from "../support/owner.js";
import { freshStack, type AcceptanceStack } from "../support/stack.js";
import { step } from "../support/steps.js";

// Scenario E: draft content with "AI-ready", an SLA, SOC 2 and a case-study figure. Each is flagged, approval
// is refused while no approved claim with evidence covers it, the default removal is suggested, and acting on
// the suggestion makes the version approvable (constitution V; feature 005 and feature 009).
const OWNER = "009 FR-007";
let stack: AcceptanceStack;
afterEach(async () => {
  await stack.close();
});

const parts = (claimId: string, withRestricted: boolean) => ({
  core: [
    { id: "c1", kind: "substantive", text: "Rejection review is where onboarding slows." },
    {
      id: "c2",
      kind: "fact",
      text: "Sender onboarding often stalls at the rejection review step.",
      claimId,
    },
    ...(withRestricted
      ? [
          { id: "c3", kind: "framing", text: "Our approach makes your data AI-ready in weeks." },
          { id: "c4", kind: "framing", text: "We back every engagement with an SLA." },
          { id: "c5", kind: "framing", text: "Our platform is SOC 2 compliant." },
          {
            id: "c6",
            kind: "framing",
            text: "In a recent case study, an exchange cut onboarding time by a third.",
          },
        ]
      : []),
    { id: "c9", kind: "cta", text: "Would a working session help?" },
  ],
  persona: [],
  account: [],
});

describe(owned(OWNER, "Scenario E: claims governance"), () => {
  it("E.01 to E.06: flagged, not approvable without a claim and evidence, removal suggested, then approvable", async () => {
    stack = await freshStack();
    const { fx } = stack;
    const op = seedOpportunity(fx);
    const claimId = seedClaim(fx);
    let versionId = "";

    await step("E.01", OWNER, "a draft with four restricted statements is created", async () => {
      const created = await stack.as("operator")("POST", `/content-opportunities/${op.id}/assets`, {
        parts: parts(claimId, true),
      });
      expect(created.status, created.body).toBe(201);
      const v = created.json<{
        versions: {
          id: string;
          findings: { code: string; statementId: string; suggestion: string }[];
        }[];
      }>().versions[0]!;
      versionId = v.id;
      // E.02 to E.03 are read from the same response so a failure names the exact statement.
      await step(
        "E.02",
        OWNER,
        "AI-ready, SLA, SOC 2 and the case-study figure are each flagged as uncovered",
        () => {
          expect(v.findings.map((f) => [f.code, f.statementId])).toEqual([
            ["restricted_claim_uncovered", "c3"],
            ["restricted_claim_uncovered", "c4"],
            ["restricted_claim_uncovered", "c5"],
            ["restricted_claim_uncovered", "c6"],
          ]);
        },
      );
      await step("E.03", OWNER, "each finding suggests the default removal", () => {
        for (const f of v.findings) expect(f.suggestion).toMatch(/^Remove/);
      });
    });
    await step(
      "E.04",
      OWNER,
      "approval is refused (422) with the blocking codes and no review is stored",
      async () => {
        const review = await stack.as("approver")("POST", `/content-versions/${versionId}/review`, {
          decision: "approved",
        });
        expect(review.status).toBe(422);
        expect(review.json<{ codes: string[] }>().codes).toEqual([
          "blocking_findings",
          "restricted_claim_uncovered",
        ]);
        expect(count(stack, "content_review")).toBe(0);
      },
    );
    let cleanId = "";
    await step(
      "E.05",
      OWNER,
      "acting on the suggestion (removing the four statements) gives a version with no blocking finding",
      async () => {
        const drafted = await stack.as("operator")(
          "POST",
          `/content-opportunities/${op.id}/assets`,
          {
            parts: parts(claimId, false),
          },
        );
        expect(drafted.status, drafted.body).toBe(201);
        const v = drafted.json<{ versions: { id: string; findings: unknown[] }[] }>().versions[0]!;
        cleanId = v.id;
        expect(v.findings).toEqual([]);
      },
    );
    await step(
      "E.06",
      OWNER,
      "the version without restricted wording is approved by a person",
      async () => {
        const review = await stack.as("approver")("POST", `/content-versions/${cleanId}/review`, {
          decision: "approved",
        });
        expect(review.status, review.body).toBeLessThan(300);
        expect(count(stack, "content_review")).toBe(1);
      },
    );
    expect(fx.email.sent).toHaveLength(0);
  });
});
