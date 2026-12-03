import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { issueToken } from "@gtm/domain";
import { applyOptOut } from "../src/modules/contacts/index.js";
import {
  actorAs,
  seedApproved,
  seedClaim,
  seedOpportunity,
} from "../test-support/content-http-flow.js";
import { buildIdentityFixture, type IdentityFixture } from "../test-support/identity-fixture.js";

// Feature 009 task T079: Scenarios E and F and the whole chain, through the real routes, over synthetic data.
let fx: IdentityFixture;
let t: { operator: string; lead: string; approver: string };
let n = 0;
beforeEach(async () => {
  fx = await buildIdentityFixture();
  t = {
    operator: (await fx.makeUser("operator@example.org", ["gtm_operator"])).token,
    lead: (await fx.makeUser("lead@example.org", ["sales_service_lead"])).token,
    approver: (await fx.makeUser("approver@example.org", ["campaign_approver"])).token,
  };
});
afterEach(async () => {
  await fx.app.close();
});
const call = (
  token: string | null,
  method: "GET" | "POST" | "PUT",
  url: string,
  payload?: unknown,
) =>
  fx.app.inject({
    method,
    url: `/api/v1${url}`,
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      "idempotency-key": `scenario-key-${++n}-pad`,
    },
    payload: payload as object | undefined,
  });

describe("Scenario E: restricted claims", () => {
  it("flags AI-ready, an SLA, SOC 2 and a case-study figure, refuses approval, and suggests removal", async () => {
    const op = seedOpportunity(fx);
    const claimId = seedClaim(fx);
    const core = [
      { id: "c1", kind: "substantive", text: "Rejection review is where onboarding slows." },
      {
        id: "c2",
        kind: "fact",
        text: "Sender onboarding often stalls at the rejection review step.",
        claimId,
      },
      { id: "c3", kind: "framing", text: "Our approach makes your data AI-ready in weeks." },
      { id: "c4", kind: "framing", text: "We back every engagement with an SLA." },
      { id: "c5", kind: "framing", text: "Our platform is SOC 2 compliant." },
      {
        id: "c6",
        kind: "framing",
        text: "In a recent case study, an exchange cut onboarding time by a third.",
      },
      { id: "c9", kind: "cta", text: "Would a working session help?" },
    ];
    const created = await call(t.operator, "POST", `/content-opportunities/${op.id}/assets`, {
      parts: { core, persona: [], account: [] },
    });
    expect(created.statusCode, created.body).toBe(201);
    const v = created.json().versions[0];
    const flagged = v.findings.map(
      (f: { code: string; statementId: string; suggestion: string }) => [
        f.code,
        f.statementId,
        f.suggestion,
      ],
    );
    expect(flagged.map((f: string[]) => f.slice(0, 2))).toEqual([
      ["restricted_claim_uncovered", "c3"],
      ["restricted_claim_uncovered", "c4"],
      ["restricted_claim_uncovered", "c5"],
      ["restricted_claim_uncovered", "c6"],
    ]);
    for (const f of flagged) expect(f[2]).toMatch(/^Remove/);
    const review = await call(t.approver, "POST", `/content-versions/${v.id}/review`, {
      decision: "approved",
    });
    expect(review.statusCode).toBe(422);
    expect(review.json().codes).toEqual(["blocking_findings", "restricted_claim_uncovered"]);
    expect(fx.db.raw.prepare("SELECT count(*) n FROM content_review").get()).toEqual({ n: 0 });
  });
});

describe("Scenario F and the whole chain", () => {
  it("sends one approved message once with its footer and headers; an unsubscribed contact is excluded, and one who leaves after approval is skipped", async () => {
    const { campaign, contactId } = await seedApproved(fx);
    // Pat unsubscribed before the build: excluded, regardless of any assistant suggestion.
    const pat = fx.db.transaction((tx) =>
      fx.routing.contacts.findOrCreateByBusinessEmail(
        tx,
        {
          email: "pat.unsubscribed@example.org",
          role: "Data Operations Manager",
          accountId: "acc-northvale",
          source: "first_party_form",
          basis: "consent",
          documentedOrigin: "synthetic",
        },
        { actorId: "system", actorType: "system", correlationId: "c", now: () => fx.clock.now },
      ),
    );
    if (!pat.ok) throw new Error(pat.code);
    fx.db.transaction((tx) =>
      applyOptOut(
        tx,
        { contactId: pat.contactId, emailHash: pat.emailHash, kind: "unsubscribe", source: "link" },
        () => fx.clock.now,
      ),
    );

    const queued = await call(t.lead, "POST", `/campaigns/${campaign.id}/send`, {});
    expect(queued.statusCode, queued.body).toBe(200);
    fx.campaigns.send.release();
    for (
      let job = fx.jobs.claimNext(["email.send"]);
      job;
      job = fx.jobs.claimNext(["email.send"])
    ) {
      await fx.campaigns.send.send((job.payload as { messageId: string }).messageId);
      fx.jobs.complete(job.id);
    }
    expect(fx.email.sent).toHaveLength(1);
    const sent = fx.email.sent[0]!;
    expect(sent.text).toContain("1 Example Street, Example City, EX 00000");
    expect(sent.text).toContain("/public/unsubscribe/");
    expect(sent.headers).toMatchObject({ "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" });
    expect(fx.email.requests.some((r) => r.to === "pat.unsubscribed@example.org")).toBe(false);
    const view = (await call(t.lead, "GET", `/campaigns/${campaign.id}`)).json();
    expect(view.state).toBe("completed");
    expect(view.approval).toMatchObject({ decision: "approve", authorId: "gtm_operator-seed" });
    const events = (
      fx.db.raw
        .prepare(
          "SELECT type FROM outbox_event WHERE type IN ('content.approved','campaign.approved','message.queued','message.sent')",
        )
        .all() as { type: string }[]
    ).map((e) => e.type);
    expect(events).toEqual([
      "content.approved",
      "campaign.approved",
      "message.queued",
      "message.sent",
    ]);

    // The recipient unsubscribes through the public link: suppressed at once.
    const token = issueToken(
      view.recipients[0].id,
      fx.campaigns.messages["settings"].unsubscribeKey,
    );
    const done = await call(null, "POST", `/public/unsubscribe/${token}`, {});
    expect(done.statusCode).toBe(200);
    expect(
      fx.db.raw.prepare("SELECT count(*) n FROM email_optout WHERE contact_id = ?").get(contactId),
    ).toEqual({ n: 1 });
  });

  it("skips a recipient who unsubscribes between approval and send", async () => {
    const { campaign, contactId } = await seedApproved(fx);
    const r = (await call(t.lead, "GET", `/campaigns/${campaign.id}`)).json().recipients[0];
    await call(t.lead, "POST", `/campaigns/${campaign.id}/send`, {});
    await call(
      null,
      "POST",
      `/public/unsubscribe/${issueToken(r.id, fx.campaigns.messages["settings"].unsubscribeKey)}`,
      {},
    );
    fx.campaigns.send.release();
    const job = fx.jobs.claimNext(["email.send"])!;
    expect(await fx.campaigns.send.send((job.payload as { messageId: string }).messageId)).toBe(
      "skipped",
    );
    expect(fx.email.sent).toHaveLength(0);
    const m = fx.campaigns.messages.list(actorAs(fx, "administrator"), campaign.id)[0]!;
    expect(m).toMatchObject({ state: "skipped", skipCode: "unsubscribed" });
    expect(contactId).toBeTruthy();
  });
});
