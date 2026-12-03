import { describe, expect, it } from "vitest";
import { HttpError } from "../src/http/errors.js";
import { buildContentHarness } from "../test-support/content-harness.js";

// Feature 009 US4 and US5 (tasks T039, T044; quickstart V15 to V21): a reason for every recipient, and
// eligibility by rule at build time, Scenario F included.
async function problem(fn: () => unknown) {
  try {
    await fn();
  } catch (e) {
    if (!(e instanceof HttpError)) throw e;
    return { status: e.status, codes: e.codes ?? [], detail: e.message };
  }
  throw new Error("expected a refusal");
}

async function setup(options: Parameters<typeof buildContentHarness>[0] = {}) {
  const h = buildContentHarness(options);
  await h.identity();
  const c = h.campaign();
  const ids = h.seedContacts("northvale");
  for (const k of ["alex", "taylor"]) await h.recommend(ids[k]!.accountId, ids[k]!.id);
  const add = (keys: string[], lockNo = h.campaigns.get(h.operator(), c.id).lockNo) =>
    h.campaigns.addRecipients(h.operator(), c.id, {
      lockNo,
      contacts: keys.map((k) => ({ contactId: ids[k]!.id, accountId: ids[k]!.accountId })),
    });
  return { h, c, ids, add };
}

describe("building a campaign", () => {
  it("V15: stores a reason with evidence for every included recipient, and the kind and author", async () => {
    const { h, c, add } = await setup();
    expect(c).toMatchObject({
      kind: "first_time",
      state: "draft",
      approvalReasons: ["first_time_campaign"],
      createdBy: "operator-1",
    });
    const view = add(["alex", "taylor"]);
    expect(view.recipients).toHaveLength(2);
    for (const r of view.recipients) {
      expect(r.state).toBe("included");
      for (const part of ["person", "offer", "now", "wouldChange"] as const) {
        expect(r.rationale[part].text.length).toBeGreaterThan(10);
        expect(r.rationale[part].evidenceRefs.length).toBeGreaterThan(0);
      }
      expect(r.eligibility).toMatchObject({
        eligible: true,
        reasons: [],
        ruleVersion: "eligibility-1",
      });
    }
    expect(h.count("message")).toBe(2);
    expect(h.count("eligibility_check", "phase = 'build'")).toBe(2);
  });

  it("V16: refuses a contact with no buyer role, and one with no recommendation for this offer", async () => {
    const { h, c } = await setup();
    const noRole = h.contact("acc-northvale", "robin.norole@northvale-hie.example");
    await h.recommend("acc-northvale", noRole.id);
    expect(
      (
        await problem(() =>
          h.campaigns.addRecipients(h.operator(), c.id, {
            lockNo: 1,
            contacts: [{ contactId: noRole.id, accountId: "acc-northvale" }],
          }),
        )
      ).codes,
    ).toEqual(["no_person_reason"]);
    const noRec = h.contact("acc-northvale", "lee.norec@northvale-hie.example", {
      buyerRole: "integration_lead",
    });
    expect(
      (
        await problem(() =>
          h.campaigns.addRecipients(h.operator(), c.id, {
            lockNo: 1,
            contacts: [{ contactId: noRec.id, accountId: "acc-northvale" }],
          }),
        )
      ).codes,
    ).toEqual(["offer_not_recommended"]);
    expect(h.count("campaign_recipient")).toBe(0);
  });

  it("V17: the stored reason does not change when the hypothesis does", async () => {
    const { h, add } = await setup();
    const before = add(["alex"]).recipients[0]!.rationale;
    h.db.raw.prepare("UPDATE account_hypothesis SET status = 'rejected'").run();
    const after = h.campaigns.get(h.reader(), h.campaigns.list(h.reader(), {})[0]!.id)
      .recipients[0]!.rationale;
    expect(after).toEqual(before);
  });

  it("V18: refuses unapproved content, a stale lock and the recipient cap; removes a recipient", async () => {
    const { h, c, add } = await setup({ maxRecipients: 1 });
    const content = h.approvedContent();
    h.db.raw.prepare("UPDATE claim SET status = 'withdrawn'").run();
    expect((await problem(() => h.campaign(content))).codes).toEqual(["content_not_approved"]);
    h.db.raw.prepare("UPDATE claim SET status = 'approved'").run();
    expect((await problem(() => add(["alex"], 99))).codes).toEqual(["stale_version"]);
    const one = add(["alex"]);
    expect((await problem(() => add(["taylor"]))).codes).toEqual(["recipient_cap"]);
    const removed = h.campaigns.removeRecipient(h.operator(), c.id, one.recipients[0]!.id);
    expect(removed.recipients).toEqual([]);
    expect(h.db.raw.prepare("SELECT state FROM message").all()).toEqual([{ state: "superseded" }]);
  });

  it("needs campaigns.read to read and campaigns.edit to build; every refusal is audited", async () => {
    const { h, c } = await setup();
    expect((await problem(() => h.campaigns.create(h.reader(), {}))).status).toBe(403);
    expect(
      (
        await problem(() =>
          h.campaigns.addRecipients(h.ai(), c.id, {
            lockNo: 1,
            contacts: [{ contactId: "x", accountId: "y" }],
          }),
        )
      ).status,
    ).toBe(403);
    expect(h.campaigns.get(h.reader(), c.id).id).toBe(c.id);
    expect(h.auditOf("campaign.create").map((a) => a.outcome)).toEqual(["success", "denied"]);
  });
});

describe("eligibility at build time", () => {
  it("V19 Scenario F: pat.unsubscribed@example.org is excluded as unsubscribed, with the rule and date", async () => {
    const { h, add } = await setup();
    const view = add(["alex", "pat"]);
    const pat = view.recipients.find((r) => r.state === "excluded")!;
    expect(pat.eligibility.reasons).toEqual(["unsubscribed"]);
    expect(pat.eligibility.ruleVersion).toBe("eligibility-1");
    expect(pat.eligibility.checks.find((x) => x.rule === "unsubscribed")).toMatchObject({
      result: "fail",
      recordedOn: "2026-12-03",
    });
    expect(h.count("message")).toBe(1);
  });

  it("V20: each fixture contact is excluded with its reason", async () => {
    const h = buildContentHarness();
    await h.identity();
    const c = h.campaign();
    const ids = h.seedContacts();
    const expected = h.FIXTURES.contacts.filter((x) => x.expect.length > 0);
    const view = h.campaigns.addRecipients(h.operator(), c.id, {
      lockNo: 1,
      contacts: expected.map((x) => ({
        contactId: ids[x.key]!.id,
        accountId: ids[x.key]!.accountId,
      })),
    });
    for (const x of expected) {
      const r = view.recipients.find((y) => y.contactId === ids[x.key]!.id)!;
      expect(r.state, x.key).toBe("excluded");
      expect(r.eligibility.reasons, x.key).toEqual(expect.arrayContaining(x.expect));
    }
  });

  it("V21: an assistant cannot include an excluded contact; re-evaluation stores a new check and never removes a reason", async () => {
    const { h, c, add, ids } = await setup();
    add(["alex", "pat"]);
    expect((await problem(() => h.campaigns.reevaluate(h.ai(), c.id))).status).toBe(403);
    h.db.transaction((tx) =>
      tx
        .prepare(
          "INSERT INTO suppression_record (id, scope, contact_id, action, reason, recorded_by, recorded_at) VALUES ('s9','contact',?,'add','Asked to stop','admin-1',?)",
        )
        .run(ids["alex"]!.id, h.now().toISOString()),
    );
    const again = h.campaigns.reevaluate(h.operator(), c.id);
    expect(again.recipients.map((r) => [r.state, r.eligibility.reasons])).toEqual([
      ["excluded", ["contact_suppressed"]],
      ["excluded", ["unsubscribed"]],
    ]);
    expect(h.count("eligibility_check", "phase = 'build'")).toBe(4);
    expect(h.db.raw.prepare("SELECT state FROM message").all()).toEqual([{ state: "superseded" }]);
  });
});
