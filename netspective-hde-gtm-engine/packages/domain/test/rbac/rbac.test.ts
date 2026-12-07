import { describe, expect, it } from "vitest";
import {
  canAssignRole,
  effectivePermissions,
  FOUNDATION_ROLE_PERMISSIONS,
  hasPermission,
  isRestrictedPermission,
  PERMISSIONS,
  ROLE_KEYS,
} from "../../src/index.js";

const role = (key: (typeof ROLE_KEYS)[number]) => ({
  key,
  permissions: FOUNDATION_ROLE_PERMISSIONS[key],
});

describe("effective permissions", () => {
  it("is empty for a user with no roles (deny by default)", () => {
    expect(effectivePermissions([])).toEqual([]);
    expect(hasPermission([], "users.manage")).toBe(false);
  });

  it("is exactly the union of the role permissions, sorted and without duplicates", () => {
    const roles = [role("gtm_operator"), role("read_only_executive")];
    expect(effectivePermissions(roles)).toEqual(
      [
        "accounts.edit",
        "accounts.import",
        "accounts.read",
        "ai_invocations.read",
        "audit.read",
        "capabilities.read",
        "claims.draft",
        "claims.read",
        "contacts.edit",
        "contacts.import",
        "contacts.read",
        "evidence.record",
        "hypotheses.edit",
        "hypotheses.read",
        "icp.assess",
        "icp.read",
        "jobs.read",
        "offers.read",
        "offers.recommend",
        "qualification.read",
        "requests.read",
        "requests.review",
        "research.read",
        "research.run",
        "review.decide",
        "signals.read",
        "signals.record",
        "stakeholders.edit",
        "waitlist.edit",
        "content.edit",
        "content.read",
        "campaigns.edit",
        "campaigns.read",
        "campaigns.send",
        "webhooks.read",
        "workshops.edit",
        "workshops.read",
        "engagement.read",
        "replies.read",
        "replies.triage",
        "buyer_statements.confirm",
        "intent.read",
        "intent.decide",
        "opportunities.read",
        "opportunities.edit",
        "opportunities.value.read",
        "experiments.read",
        "experiments.manage",
        "analytics.read",
      ].sort(),
    );
  });

  it("gives administrator every foundation permission", () => {
    expect(effectivePermissions([role("administrator")])).toEqual([...PERMISSIONS].sort());
  });

  it("gives campaign_approver the claim, notice and approval permissions (features 005, 006, 009)", () => {
    expect(effectivePermissions([role("campaign_approver")])).toEqual(
      [
        "claims.approve",
        "claims.draft",
        "claims.phrases.manage",
        "claims.read",
        "notices.approve",
        "notices.manage",
        "content.read",
        "campaigns.read",
        "content.approve",
        "campaigns.approve",
        "email.settings.approve",
        "engagement.read",
        "replies.read",
        "replies.approve",
      ].sort(),
    );
  });

  it("keeps engagement and reply permissions with the right roles (feature 010)", () => {
    const holders = (p: string) =>
      ROLE_KEYS.filter((r) => (FOUNDATION_ROLE_PERMISSIONS[r] as readonly string[]).includes(p));
    const all = [...ROLE_KEYS];
    expect(holders("engagement.read")).toEqual(all);
    expect(holders("replies.read")).toEqual(all);
    for (const p of ["replies.triage", "buyer_statements.confirm"]) {
      expect(holders(p)).toEqual([
        "gtm_operator",
        "research_analyst",
        "sales_service_lead",
        "administrator",
      ]);
    }
    expect(holders("replies.approve")).toEqual([
      "sales_service_lead",
      "campaign_approver",
      "administrator",
    ]);
    expect(holders("webhooks.manage")).toEqual(["administrator"]);
    expect(isRestrictedPermission("replies.approve")).toBe(true);
    expect(isRestrictedPermission("webhooks.manage")).toBe(true);
    expect(isRestrictedPermission("replies.triage")).toBe(false);
  });

  it("keeps intent permissions with the right roles (feature 011)", () => {
    const holders = (p: string) =>
      ROLE_KEYS.filter((r) => (FOUNDATION_ROLE_PERMISSIONS[r] as readonly string[]).includes(p));
    expect(holders("intent.read")).toEqual(ROLE_KEYS.filter((r) => r !== "campaign_approver"));
    expect(holders("intent.decide")).toEqual([
      "gtm_operator",
      "research_analyst",
      "sales_service_lead",
      "administrator",
    ]);
    expect(holders("intent.approve")).toEqual(["sales_service_lead", "administrator"]);
    expect(isRestrictedPermission("intent.approve")).toBe(true);
    expect(isRestrictedPermission("intent.decide")).toBe(false);
  });

  it("keeps pipeline, experiment and analytics permissions with the right roles (feature 012)", () => {
    const holders = (p: string) =>
      ROLE_KEYS.filter((r) => (FOUNDATION_ROLE_PERMISSIONS[r] as readonly string[]).includes(p));
    const readers = ROLE_KEYS.filter((r) => r !== "campaign_approver");
    for (const key of ["opportunities.read", "experiments.read", "analytics.read"]) {
      expect(holders(key)).toEqual(readers);
    }
    expect(holders("opportunities.value.read")).toEqual([
      "sales_service_lead",
      "administrator",
      "read_only_executive",
    ]);
    for (const key of ["opportunities.edit", "experiments.manage"]) {
      expect(holders(key)).toEqual(["gtm_operator", "sales_service_lead", "administrator"]);
    }
    for (const key of [
      "opportunities.value.record",
      "experiments.decide",
      "analytics.targets.manage",
    ]) {
      expect(holders(key)).toEqual(["sales_service_lead", "administrator"]);
      expect(isRestrictedPermission(key)).toBe(true);
    }
    expect(holders("crm.manage")).toEqual(["administrator"]);
    expect(isRestrictedPermission("crm.manage")).toBe(true);
    expect(isRestrictedPermission("opportunities.edit")).toBe(false);
    expect(isRestrictedPermission("experiments.manage")).toBe(false);
  });

  it("keeps routing, notice and wait-list permissions with the right roles (feature 006)", () => {
    for (const key of ["routing.rules.manage", "notices.approve"]) {
      expect(isRestrictedPermission(key)).toBe(true);
    }
    const holders = (p: string) =>
      ROLE_KEYS.filter((r) => (FOUNDATION_ROLE_PERMISSIONS[r] as readonly string[]).includes(p));
    expect(holders("routing.rules.manage")).toEqual(["sales_service_lead", "administrator"]);
    expect(holders("notices.approve")).toEqual(["campaign_approver", "administrator"]);
    expect(holders("offers.recommend")).toEqual([
      "gtm_operator",
      "sales_service_lead",
      "administrator",
    ]);
    expect(holders("requests.read")).toEqual([
      "gtm_operator",
      "research_analyst",
      "sales_service_lead",
      "administrator",
    ]);
  });

  it("keeps claim and paid-type approval restricted and held only by the right roles (feature 005)", () => {
    for (const key of ["claims.approve", "paid_types.approve"]) {
      expect(isRestrictedPermission(key)).toBe(true);
    }
    const holders = (p: string) =>
      ROLE_KEYS.filter((r) => (FOUNDATION_ROLE_PERMISSIONS[r] as readonly string[]).includes(p));
    expect(holders("claims.approve")).toEqual([
      "sales_service_lead",
      "campaign_approver",
      "administrator",
    ]);
    expect(holders("paid_types.approve")).toEqual(["sales_service_lead", "administrator"]);
    expect(holders("capabilities.examples.read")).toEqual(["sales_service_lead", "administrator"]);
  });

  it("keeps workshop permissions with the right roles (feature 007)", () => {
    expect(isRestrictedPermission("workshops.output.approve")).toBe(true);
    expect(isRestrictedPermission("workshops.edit")).toBe(false);
    const holders = (p: string) =>
      ROLE_KEYS.filter((r) => (FOUNDATION_ROLE_PERMISSIONS[r] as readonly string[]).includes(p));
    expect(holders("workshops.read")).toEqual([
      "gtm_operator",
      "research_analyst",
      "technical_sme_reviewer",
      "sales_service_lead",
      "administrator",
      "read_only_executive",
    ]);
    expect(holders("workshops.edit")).toEqual([
      "gtm_operator",
      "sales_service_lead",
      "administrator",
    ]);
    expect(holders("workshops.output.approve")).toEqual(["sales_service_lead", "administrator"]);
  });

  it("keeps qualification permissions with the right roles (feature 008)", () => {
    expect(isRestrictedPermission("qualification.confirm")).toBe(true);
    expect(isRestrictedPermission("qualification.rules.approve")).toBe(true);
    expect(isRestrictedPermission("qualification.edit")).toBe(false);
    const holders = (p: string) =>
      ROLE_KEYS.filter((r) => (FOUNDATION_ROLE_PERMISSIONS[r] as readonly string[]).includes(p));
    expect(holders("qualification.read")).toEqual([
      "gtm_operator",
      "research_analyst",
      "technical_sme_reviewer",
      "sales_service_lead",
      "administrator",
      "read_only_executive",
    ]);
    for (const p of [
      "qualification.edit",
      "qualification.confirm",
      "scope.requests.edit",
      "qualification.rules.manage",
    ]) {
      expect(holders(p), p).toEqual(["sales_service_lead", "administrator"]);
    }
    expect(holders("qualification.rules.approve")).toEqual(["administrator"]);
  });

  it("keeps content and campaign permissions with the right roles (feature 009)", () => {
    const holders = (p: string) =>
      ROLE_KEYS.filter((r) => (FOUNDATION_ROLE_PERMISSIONS[r] as readonly string[]).includes(p));
    for (const p of ["content.approve", "campaigns.approve", "email.settings.approve"]) {
      expect(isRestrictedPermission(p), p).toBe(true);
    }
    for (const p of ["content.edit", "campaigns.edit", "campaigns.send", "email.settings.manage"]) {
      expect(isRestrictedPermission(p), p).toBe(false);
    }
    for (const p of ["content.read", "campaigns.read"]) {
      expect(holders(p), p).toEqual([
        "gtm_operator",
        "research_analyst",
        "technical_sme_reviewer",
        "sales_service_lead",
        "campaign_approver",
        "administrator",
        "read_only_executive",
      ]);
    }
    expect(holders("content.edit")).toEqual([
      "gtm_operator",
      "research_analyst",
      "sales_service_lead",
      "administrator",
    ]);
    for (const p of ["campaigns.edit", "campaigns.send"]) {
      expect(holders(p), p).toEqual(["gtm_operator", "sales_service_lead", "administrator"]);
    }
    expect(holders("email.settings.manage")).toEqual(["sales_service_lead", "administrator"]);
    for (const p of ["content.approve", "campaigns.approve", "email.settings.approve"]) {
      expect(holders(p), p).toEqual(["campaign_approver", "administrator"]);
    }
  });

  it("has no deny rules: adding a role never removes a permission", () => {
    const one = effectivePermissions([role("gtm_operator")]);
    const two = effectivePermissions([role("gtm_operator"), role("campaign_approver")]);
    expect(two).toEqual(expect.arrayContaining(one));
  });

  it("ignores permission keys it does not know", () => {
    expect(effectivePermissions([{ key: "x", permissions: ["bogus.perm", "jobs.read"] }])).toEqual([
      "jobs.read",
    ]);
  });

  it("answers hasPermission from the union", () => {
    const roles = [role("gtm_operator")];
    expect(hasPermission(roles, "jobs.read")).toBe(true);
    expect(hasPermission(roles, "users.manage")).toBe(false);
  });
});

describe("canAssignRole", () => {
  it("lets human users hold any role", () => {
    for (const key of ROLE_KEYS) expect(canAssignRole("human", role(key)).allowed).toBe(true);
  });

  it.each(["ai", "system"] as const)("refuses restricted roles to %s actors", (actorType) => {
    for (const key of ["administrator", "campaign_approver", "technical_sme_reviewer"] as const) {
      const result = canAssignRole(actorType, role(key));
      expect(result.allowed).toBe(false);
    }
  });

  it.each(["ai", "system"] as const)(
    "refuses any role carrying users.manage, approval or quarantine.review to %s",
    (actorType) => {
      for (const permission of ["users.manage", "quarantine.review", "campaign.approve"]) {
        expect(canAssignRole(actorType, { key: "custom", permissions: [permission] }).allowed).toBe(
          false,
        );
      }
    },
  );

  it("refuses an unrecognised actor type", () => {
    expect(canAssignRole("robot" as never, role("gtm_operator")).allowed).toBe(false);
  });
});
