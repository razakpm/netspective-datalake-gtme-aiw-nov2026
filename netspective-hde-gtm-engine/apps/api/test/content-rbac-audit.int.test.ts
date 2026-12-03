import { describe, expect, it } from "vitest";
import { FOUNDATION_ROLE_PERMISSIONS, type Permission, type RoleKey } from "@gtm/domain";
import { HttpError } from "../src/http/errors.js";
import { approvedCampaign } from "../test-support/campaign-flow.js";

// Feature 009 task T081 (quickstart V39, V40): every role lacking the right is refused with one audited
// denial; an AI or system actor can never approve, queue or send; no audit record, event or log carries an
// address, a subject, a body or a name.
const ROLES = Object.keys(FOUNDATION_ROLE_PERMISSIONS) as RoleKey[];
async function status(fn: () => unknown): Promise<number> {
  try {
    await fn();
    return 200;
  } catch (e) {
    if (e instanceof HttpError) return e.status;
    throw e;
  }
}

describe("roles and audit for content and campaigns", () => {
  it("refuses each role without the right, once audited, for the gated operations", async () => {
    const { h, c } = await approvedCampaign();
    const as = (role: RoleKey) => ({
      ...h.admin(),
      userId: `${role}-x`,
      permissions: FOUNDATION_ROLE_PERMISSIONS[role],
    });
    const ops: [Permission, string, (role: RoleKey) => unknown][] = [
      ["campaigns.read", "campaign.read", (r) => h.campaigns.get(as(r), c.id)],
      ["content.read", "content_opportunity.list", (r) => h.opportunities.list(as(r), {})],
      [
        "email.settings.manage",
        "email_policy.propose",
        (r) =>
          h.settings.proposePolicy(as(r), {
            coveredJurisdictions: ["US"],
            rules: {},
            rationale: "A role test proposal.",
          }),
      ],
    ];
    for (const [permission, action, op] of ops) {
      for (const role of ROLES) {
        const before = h.count("audit_event", `action = '${action}' AND outcome = 'denied'`);
        const s = await status(() => op(role));
        const holds = FOUNDATION_ROLE_PERMISSIONS[role].includes(permission);
        expect(s === 403, `${role} ${permission}`).toBe(!holds);
        expect(
          h.count("audit_event", `action = '${action}' AND outcome = 'denied'`) - before,
          `${role} ${permission}`,
        ).toBe(holds ? 0 : 1);
      }
    }
  });

  it("never lets an AI or a system actor approve, queue, send or review", async () => {
    const { h, c } = await approvedCampaign();
    for (const who of [h.ai(), h.system()]) {
      expect(await status(() => h.campaigns.decide(who, c.id, { decision: "approve" }))).toBe(403);
      expect(await status(() => h.send.queue(who, c.id))).toBe(403);
      expect(await status(() => h.campaigns.submit(who, c.id))).toBe(403);
      expect(await status(() => h.assets.review(who, "any", { decision: "approved" }))).toBe(403);
      expect(await status(() => h.settings.approvePolicy(who, "email-policy-v1"))).toBe(403);
    }
  });

  it("keeps addresses, subjects, bodies and names out of audit records and events", async () => {
    const { h, c } = await approvedCampaign();
    h.send.queue(h.lead(), c.id);
    await h.runSends();
    const text = JSON.stringify([
      h.db.raw.prepare("SELECT before_summary, after_summary FROM audit_event").all(),
      h.db.raw.prepare("SELECT payload FROM outbox_event").all(),
    ]);
    for (const banned of [
      "@northvale-hie.example",
      "@example.org",
      "A practical note on sender onboarding",
      "Rejection review is where",
      "Netspective",
      "1 Example Street",
    ]) {
      expect(text, banned).not.toContain(banned);
    }
  });
});
