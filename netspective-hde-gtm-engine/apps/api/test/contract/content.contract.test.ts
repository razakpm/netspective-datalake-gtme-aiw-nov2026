import type { LightMyRequestResponse } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FOUNDATION_ROLE_PERMISSIONS, issueToken } from "@gtm/domain";
import { contentSeed } from "../../test-support/content-seed.js";
import { buildIdentityFixture, type IdentityFixture } from "../../test-support/identity-fixture.js";
import { Contract } from "../../test-support/openapi-contract.js";

// Feature 009: real responses are validated against
// specs/009-content-communication/contracts/content.openapi.yaml (tasks T024, T033, T042, T047, T053,
// T061, T071, T082).
const contract = new Contract("content.openapi.yaml", "009-content-communication");
let fx: IdentityFixture;
let t: { operator: string; lead: string; approver: string; approver2: string; reader: string };
let n = 0;
beforeEach(async () => {
  fx = await buildIdentityFixture();
  t = {
    operator: (await fx.makeUser("operator@example.org", ["gtm_operator"])).token,
    lead: (await fx.makeUser("lead@example.org", ["sales_service_lead"])).token,
    approver: (await fx.makeUser("approver@example.org", ["campaign_approver"])).token,
    approver2: (await fx.makeUser("approver2@example.org", ["campaign_approver"])).token,
    reader: (await fx.makeUser("reader@example.org", ["read_only_executive"])).token,
  };
});
afterEach(async () => {
  await fx.app.close();
});
type Method = "GET" | "POST" | "PUT";
const call = (token: string | null, method: Method, url: string, payload?: unknown) =>
  fx.app.inject({
    method,
    url: `/api/v1${url}`,
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      "idempotency-key": `content-key-${++n}-padding`,
    },
    payload: payload as object | undefined,
  });
/** Operations whose real response was checked against the contract, for the all-operations check. */
const covered = new Set<string>();
const conforms = (path: string, method: string, res: LightMyRequestResponse) => {
  covered.add(`${method.toUpperCase()} ${path}`);
  expect(
    contract.check(path, method, res.statusCode, String(res.headers["content-type"]), res.json()),
    `${method} ${path} ${res.statusCode}: ${res.body.slice(0, 300)}`,
  ).toEqual([]);
};
const seed = () => contentSeed(fx.db, () => fx.clock.now);
async function opportunity() {
  const s = seed();
  const org = s.seedOrg("northvale");
  const hyp = s.hypothesis(org.id);
  const res = await call(t.operator, "POST", "/content-opportunities", {
    icpKey: "icp1",
    personaKey: "integration_lead",
    offerId: "offer-1",
    substantivePoint: "Sender onboarding often slows at the rejection review step.",
    sources: [{ kind: "hypothesis", refId: hyp.id, role: "supporting" }],
  });
  expect(res.statusCode, res.body).toBe(201);
  return res;
}

const CLAIM = "Sender onboarding often stalls at the rejection review step.";
function claim(text = CLAIM): string {
  const id = `claim-${++n}`;
  const at = fx.clock.now.toISOString();
  fx.db.raw
    .prepare(
      "INSERT INTO claim (id, text, declared_class, effective_class, status, drafted_by, drafted_at, version_no) VALUES (?,?,NULL,'general','approved','someone-else',?,1)",
    )
    .run(id, text, at);
  fx.db.raw
    .prepare(
      "INSERT INTO claim_evidence (id, claim_id, kind, reference, owner, added_by, added_at, expires_at) VALUES (?,?,'document','doc-1','owner','someone-else',?,?)",
    )
    .run(`ev-${id}`, id, at, new Date(fx.clock.now.getTime() + 300 * 86_400_000).toISOString());
  return id;
}
const parts = (claimId: string) => ({
  core: [
    { id: "c1", kind: "substantive", text: "Rejection review is where onboarding slows." },
    { id: "c2", kind: "fact", text: CLAIM, claimId },
    { id: "c9", kind: "cta", text: "Would a working session on sender readiness help?" },
  ],
  persona: [],
  account: [],
});
async function asset() {
  const op = (await opportunity()).json() as { id: string };
  const claimId = claim();
  const res = await call(t.operator, "POST", `/content-opportunities/${op.id}/assets`, {
    title: "Onboarding note",
    parts: parts(claimId),
  });
  expect(res.statusCode, res.body).toBe(201);
  return {
    op,
    claimId,
    res,
    asset: res.json() as { id: string; lockNo: number; versions: { id: string }[] },
  };
}

describe("content assets (US2)", () => {
  it("create, read, save, check and review conform, with refusals", async () => {
    const { op, claimId, res, asset: a } = await asset();
    conforms("/content-opportunities/{id}/assets", "post", res);
    conforms("/content-assets/{id}", "get", await call(t.reader, "GET", `/content-assets/${a.id}`));
    const saved = await call(t.operator, "PUT", `/content-assets/${a.id}`, {
      parts: parts(claimId),
      changeReason: "Tighter wording",
      lockNo: a.lockNo,
    });
    expect(saved.statusCode, saved.body).toBe(200);
    conforms("/content-assets/{id}", "put", saved);
    const stale = await call(t.operator, "PUT", `/content-assets/${a.id}`, {
      parts: parts(claimId),
      changeReason: "Again",
      lockNo: a.lockNo,
    });
    expect(stale.statusCode).toBe(409);
    conforms("/content-assets/{id}", "put", stale);
    const checked = await call(t.reader, "POST", "/content-checks", {
      parts: {
        ...parts(claimId),
        core: [{ id: "c3", kind: "framing", text: "We back every engagement with an SLA." }],
      },
    });
    expect(checked.statusCode).toBe(200);
    expect(checked.json().blocking).toBe(true);
    conforms("/content-checks", "post", checked);
    const badCheck = await call(t.reader, "POST", "/content-checks", { parts: {} });
    expect(badCheck.statusCode).toBe(400);
    conforms("/content-checks", "post", badCheck);

    const vid = a.versions[0]!.id;
    const own = await call(t.operator, "POST", `/content-versions/${vid}/review`, {
      decision: "approved",
    });
    expect(own.statusCode).toBe(403);
    conforms("/content-versions/{id}/review", "post", own);
    const noReason = await call(t.approver, "POST", `/content-versions/${vid}/review`, {
      decision: "rejected",
    });
    expect(noReason.statusCode).toBe(422);
    conforms("/content-versions/{id}/review", "post", noReason);
    const reviewed = await call(t.approver, "POST", `/content-versions/${vid}/review`, {
      decision: "approved",
    });
    expect(reviewed.statusCode, reviewed.body).toBe(201);
    conforms("/content-versions/{id}/review", "post", reviewed);
    const missing = await call(t.approver, "POST", "/content-versions/nope/review", {
      decision: "approved",
    });
    expect(missing.statusCode).toBe(404);
    conforms("/content-versions/{id}/review", "post", missing);
    conforms("/content-assets/{id}", "get", await call(t.reader, "GET", "/content-assets/nope"));

    const unsupported = await call(t.operator, "POST", `/content-opportunities/${op.id}/assets`, {
      parts: {
        ...parts(claimId),
        core: [{ id: "c2", kind: "fact", text: "Not the claim.", claimId }],
      },
    });
    expect(unsupported.statusCode).toBe(422);
    conforms("/content-opportunities/{id}/assets", "post", unsupported);
  });

  it("the assistant draft conforms, and refuses when unavailable", async () => {
    const op = (await opportunity()).json() as { id: string };
    const claimId = claim();
    fx.workshopRules.length = 0;
    fx.workshopRules.push({
      task: "synthesis",
      whenTextIncludes: ["opportunity"],
      repeat: true,
      respond: {
        entityIds: { opportunityId: op.id },
        core: [
          { ref: "c1", kind: "substantive", text: "Rejection review is where onboarding slows." },
          { ref: "c2", kind: "fact", text: CLAIM, claimId },
          { ref: "c3", kind: "cta", text: "Would a working session help?" },
        ],
        persona: [],
        account: [],
        inferences: [],
        unknowns: [],
        confidence: "medium",
        rationale: "Draft from the opportunity.",
        reviewStatus: "unreviewed",
      },
    });
    const drafted = await call(t.operator, "POST", `/content-opportunities/${op.id}/drafts`, {});
    expect(drafted.statusCode, drafted.body).toBe(201);
    conforms("/content-opportunities/{id}/drafts", "post", drafted);
    fx.workshopRules.length = 0;
    fx.workshopRules.push({
      task: "synthesis",
      whenTextIncludes: [""],
      repeat: true,
      respond: { nope: true },
    });
    const failed = await call(t.operator, "POST", `/content-opportunities/${op.id}/drafts`, {});
    expect(failed.statusCode).toBe(503);
    conforms("/content-opportunities/{id}/drafts", "post", failed);
    const denied = await call(t.reader, "POST", `/content-opportunities/${op.id}/drafts`, {});
    expect(denied.statusCode).toBe(403);
    conforms("/content-opportunities/{id}/drafts", "post", denied);
  });
});

const IDENTITY = {
  fromName: "Netspective",
  sendingSubdomain: "mail.netspective.example",
  replyTo: "replies@netspective.example",
  postalAddress: "1 Example Street, Example City, EX 00000",
};
async function readyCampaign() {
  const saved = await call(t.lead, "PUT", "/email/sender-identity", IDENTITY);
  expect(saved.statusCode, saved.body).toBe(200);
  fx.email.setDomain("mail.netspective.example", { verified: true, dkimVerified: true });
  const verified = await call(t.lead, "POST", "/email/sender-identity/verify", {});
  expect(verified.statusCode, verified.body).toBe(200);
  const { asset: a } = await asset();
  const reviewed = await call(t.approver, "POST", `/content-versions/${a.versions[0]!.id}/review`, {
    decision: "approved",
  });
  expect(reviewed.statusCode, reviewed.body).toBe(201);
  const s = seed();
  s.seedOrg("northvale");
  const people: { id: string }[] = [];
  for (const email of [
    "alex.interop@northvale-hie.example",
    "taylor.onboarding@northvale-hie.example",
  ]) {
    const r = fx.db.transaction((tx) =>
      fx.routing.contacts.findOrCreateByBusinessEmail(
        tx,
        {
          email,
          role: "Integration Lead",
          accountId: "acc-northvale",
          source: "first_party_form",
          basis: "b2b_legitimate_interest",
          documentedOrigin: "synthetic",
        },
        { actorId: "system", actorType: "system", correlationId: "c", now: () => fx.clock.now },
      ),
    );
    if (!r.ok) throw new Error(r.code);
    fx.db.raw
      .prepare(
        "UPDATE account_contact_relationship SET role_inferred = 'integration_lead' WHERE contact_id = ?",
      )
      .run(r.contactId);
    await fx.routing.recommendations.recommend(
      {
        userId: "op",
        actorType: "human",
        correlationId: "c",
        permissions: FOUNDATION_ROLE_PERMISSIONS.administrator,
        now: () => fx.clock.now,
      },
      { accountId: "acc-northvale", contactId: r.contactId },
    );
    people.push({ id: r.contactId });
  }
  const created = await call(t.operator, "POST", "/campaigns", {
    name: "Offer 1 first wave",
    icpKey: "icp1",
    offerId: "offer-1",
    assetId: a.id,
    contentVersionNo: 1,
  });
  expect(created.statusCode, created.body).toBe(201);
  return { created, people, campaign: created.json() as { id: string; lockNo: number } };
}

describe("campaigns, messages and sending (US4 to US7)", () => {
  it("every campaign operation conforms, through approval and sending", async () => {
    const { created, people, campaign } = await readyCampaign();
    conforms("/campaigns", "post", created);
    const denied = await call(t.reader, "POST", "/campaigns", { name: "x" });
    expect(denied.statusCode).toBe(403);
    conforms("/campaigns", "post", denied);
    conforms("/campaigns", "get", await call(t.reader, "GET", "/campaigns"));
    conforms("/campaigns/{id}", "get", await call(t.reader, "GET", `/campaigns/${campaign.id}`));
    conforms("/campaigns/{id}", "get", await call(t.reader, "GET", "/campaigns/nope"));

    const added = await call(t.operator, "POST", `/campaigns/${campaign.id}/recipients`, {
      lockNo: campaign.lockNo,
      contacts: people.map((p) => ({ contactId: p.id, accountId: "acc-northvale" })),
    });
    expect(added.statusCode, added.body).toBe(200);
    conforms("/campaigns/{id}/recipients", "post", added);
    const stale = await call(t.operator, "POST", `/campaigns/${campaign.id}/recipients`, {
      lockNo: 1,
      contacts: [{ contactId: people[0]!.id, accountId: "acc-northvale" }],
    });
    expect(stale.statusCode).toBe(409);
    conforms("/campaigns/{id}/recipients", "post", stale);
    const evaluated = await call(t.operator, "POST", `/campaigns/${campaign.id}/evaluate`, {});
    expect(evaluated.statusCode).toBe(200);
    conforms("/campaigns/{id}/evaluate", "post", evaluated);

    const messages = await call(t.reader, "GET", `/campaigns/${campaign.id}/messages`);
    conforms("/campaigns/{id}/messages", "get", messages);
    const m = (messages.json() as { items: { id: string }[] }).items[0]!;
    conforms("/messages/{id}", "get", await call(t.reader, "GET", `/messages/${m.id}`));
    conforms("/messages/{id}", "get", await call(t.reader, "GET", "/messages/nope"));
    const edited = await call(t.operator, "PUT", `/messages/${m.id}/personalisation`, {
      personal: [
        {
          id: "p1",
          kind: "framing",
          text: "Integration leads often own this review.",
          inputs: [{ kind: "role", ref: "integration_lead" }],
        },
      ],
    });
    expect(edited.statusCode, edited.body).toBe(200);
    conforms("/messages/{id}/personalisation", "put", edited);

    const early = await call(t.lead, "POST", `/campaigns/${campaign.id}/send`, {});
    expect(early.statusCode).toBe(409);
    conforms("/campaigns/{id}/send", "post", early);
    const submitted = await call(t.operator, "POST", `/campaigns/${campaign.id}/submit`, {});
    expect(submitted.statusCode, submitted.body).toBe(200);
    conforms("/campaigns/{id}/submit", "post", submitted);
    const resubmit = await call(t.operator, "POST", `/campaigns/${campaign.id}/submit`, {});
    expect(resubmit.statusCode).toBe(409);
    conforms("/campaigns/{id}/submit", "post", resubmit);
    const byAuthor = await call(t.operator, "POST", `/campaigns/${campaign.id}/approvals`, {
      decision: "approve",
    });
    expect(byAuthor.statusCode).toBe(403);
    conforms("/campaigns/{id}/approvals", "post", byAuthor);
    const approved = await call(t.approver2, "POST", `/campaigns/${campaign.id}/approvals`, {
      decision: "approve",
    });
    expect(approved.statusCode, approved.body).toBe(201);
    conforms("/campaigns/{id}/approvals", "post", approved);

    const queued = await call(t.lead, "POST", `/campaigns/${campaign.id}/send`, {});
    expect(queued.statusCode, queued.body).toBe(200);
    conforms("/campaigns/{id}/send", "post", queued);
    await fx.campaigns.send.release();
    const job = fx.jobs.claimNext(["email.send"]);
    if (job) await fx.campaigns.send.send((job.payload as { messageId: string }).messageId);
    expect(fx.email.sent.length).toBeGreaterThan(0);

    const cancelLate = await call(t.operator, "POST", `/campaigns/${campaign.id}/cancel`, {
      reason: "Changed our mind",
    });
    expect(cancelLate.statusCode).toBe(409);
    conforms("/campaigns/{id}/cancel", "post", cancelLate);
  });

  it("removing a recipient and cancelling a draft conform", async () => {
    const { campaign, people } = await readyCampaign();
    const added = await call(t.operator, "POST", `/campaigns/${campaign.id}/recipients`, {
      lockNo: campaign.lockNo,
      contacts: [{ contactId: people[0]!.id, accountId: "acc-northvale" }],
    });
    const rid = (added.json() as { recipients: { id: string }[] }).recipients[0]!.id;
    const removed = await call(
      t.operator,
      "POST",
      `/campaigns/${campaign.id}/recipients/${rid}/remove`,
      {},
    );
    expect(removed.statusCode, removed.body).toBe(200);
    conforms("/campaigns/{id}/recipients/{recipientId}/remove", "post", removed);
    const missing = await call(
      t.operator,
      "POST",
      `/campaigns/${campaign.id}/recipients/nope/remove`,
      {},
    );
    expect(missing.statusCode).toBe(404);
    conforms("/campaigns/{id}/recipients/{recipientId}/remove", "post", missing);
    const cancelled = await call(t.operator, "POST", `/campaigns/${campaign.id}/cancel`, {
      reason: "Superseded by another wave",
    });
    expect(cancelled.statusCode, cancelled.body).toBe(200);
    conforms("/campaigns/{id}/cancel", "post", cancelled);
  });
});

describe("email settings and public unsubscribe (US8)", () => {
  it("settings operations conform and never return a secret", async () => {
    const missing = await call(t.reader, "GET", "/email/sender-identity");
    expect(missing.statusCode).toBe(404);
    conforms("/email/sender-identity", "get", missing);
    const saved = await call(t.lead, "PUT", "/email/sender-identity", IDENTITY);
    conforms("/email/sender-identity", "put", saved);
    const denied = await call(t.operator, "PUT", "/email/sender-identity", IDENTITY);
    expect(denied.statusCode).toBe(403);
    conforms("/email/sender-identity", "put", denied);
    conforms(
      "/email/sender-identity",
      "get",
      await call(t.reader, "GET", "/email/sender-identity"),
    );
    conforms(
      "/email/sender-identity/verify",
      "post",
      await call(t.lead, "POST", "/email/sender-identity/verify", {}),
    );
    const status = await call(t.reader, "GET", "/email/status");
    conforms("/email/status", "get", status);
    expect(status.body).not.toMatch(/secret|key/i);
    conforms(
      "/email/compliance-policies",
      "get",
      await call(t.reader, "GET", "/email/compliance-policies"),
    );
    const proposed = await call(t.lead, "POST", "/email/compliance-policies", {
      coveredJurisdictions: ["US", "CA"],
      rules: { maxLinks: 5 },
      rationale: "Add Canada after a legal review (hypothesis).",
    });
    expect(proposed.statusCode, proposed.body).toBe(201);
    conforms("/email/compliance-policies", "post", proposed);
    const id = proposed.json().id as string;
    const own = await call(t.lead, "POST", `/email/compliance-policies/${id}/approve`, {});
    expect(own.statusCode).toBe(403);
    conforms("/email/compliance-policies/{id}/approve", "post", own);
    const ok = await call(t.approver, "POST", `/email/compliance-policies/${id}/approve`, {});
    expect(ok.statusCode, ok.body).toBe(200);
    conforms("/email/compliance-policies/{id}/approve", "post", ok);
  });

  it("the public unsubscribe pair conforms without a bearer token, including the one-click form body", async () => {
    const { campaign, people } = await readyCampaign();
    const added = await call(t.operator, "POST", `/campaigns/${campaign.id}/recipients`, {
      lockNo: campaign.lockNo,
      contacts: [{ contactId: people[0]!.id, accountId: "acc-northvale" }],
    });
    const rid = (added.json() as { recipients: { id: string }[] }).recipients[0]!.id;
    const token = issueToken(rid, fx.campaigns.messages["settings"].unsubscribeKey);
    const page = await call(null, "GET", `/public/unsubscribe/${token}`);
    expect(page.statusCode).toBe(200);
    conforms("/public/unsubscribe/{token}", "get", page);
    const bad = await call(null, "GET", "/public/unsubscribe/not-a-token");
    expect(bad.json()).toEqual(page.json());
    const oneClick = await fx.app.inject({
      method: "POST",
      url: `/api/v1/public/unsubscribe/${token}`,
      headers: { "content-type": "application/x-www-form-urlencoded" },
      payload: "List-Unsubscribe=One-Click",
    });
    expect(oneClick.statusCode, oneClick.body).toBe(200);
    conforms("/public/unsubscribe/{token}", "post", oneClick);
    expect(fx.db.raw.prepare("SELECT used_via FROM unsubscribe_token").get()).toEqual({
      used_via: "one_click",
    });
    const again = await call(null, "POST", `/public/unsubscribe/${token}`, {});
    expect(again.statusCode).toBe(200);
    expect(fx.db.raw.prepare("SELECT count(*) n FROM email_optout").get()).toEqual({ n: 1 });
  });
});

describe("content opportunities (US1)", () => {
  it("create, list, read and transition conform, with refusals", async () => {
    const created = await opportunity();
    conforms("/content-opportunities", "post", created);
    const id = created.json().id as string;
    conforms(
      "/content-opportunities",
      "get",
      await call(t.reader, "GET", "/content-opportunities"),
    );
    conforms(
      "/content-opportunities/{id}",
      "get",
      await call(t.reader, "GET", `/content-opportunities/${id}`),
    );
    const moved = await call(t.lead, "POST", `/content-opportunities/${id}/transition`, {
      to: "drafting",
      lockNo: 1,
    });
    expect(moved.statusCode).toBe(200);
    conforms("/content-opportunities/{id}/transition", "post", moved);

    const stale = await call(t.lead, "POST", `/content-opportunities/${id}/transition`, {
      to: "in_review",
      lockNo: 1,
    });
    expect(stale.statusCode).toBe(409);
    conforms("/content-opportunities/{id}/transition", "post", stale);
    const noReason = await call(t.lead, "POST", `/content-opportunities/${id}/transition`, {
      to: "retired",
      lockNo: 2,
    });
    expect(noReason.statusCode).toBe(422);
    conforms("/content-opportunities/{id}/transition", "post", noReason);
    const missing = await call(t.reader, "GET", "/content-opportunities/nope");
    expect(missing.statusCode).toBe(404);
    conforms("/content-opportunities/{id}", "get", missing);

    const denied = await call(t.reader, "POST", "/content-opportunities", {
      icpKey: "icp1",
      personaKey: "integration_lead",
      offerId: "offer-1",
      substantivePoint: "Sender onboarding often slows at rejection review.",
      sources: [{ kind: "hypothesis", refId: "x", role: "supporting" }],
    });
    expect(denied.statusCode).toBe(403);
    conforms("/content-opportunities", "post", denied);
    const invalid = await call(t.operator, "POST", "/content-opportunities", {
      icpKey: "icp1",
      personaKey: "integration_lead",
      offerId: "offer-1",
      substantivePoint: "Sender onboarding often slows at rejection review.",
      sources: [{ kind: "hypothesis", refId: "nope", role: "supporting" }],
    });
    expect(invalid.statusCode).toBe(422);
    expect(invalid.json().codes).toContain("opportunity_source_invalid");
    conforms("/content-opportunities", "post", invalid);
    const unknownOffer = await call(t.operator, "POST", "/content-opportunities", {
      icpKey: "icp1",
      personaKey: "integration_lead",
      offerId: "offer-99",
      substantivePoint: "Sender onboarding often slows at rejection review.",
      sources: [{ kind: "hypothesis", refId: "nope", role: "supporting" }],
    });
    expect(unknownOffer.statusCode).toBe(404);
    conforms("/content-opportunities", "post", unknownOffer);
    const badBody = await call(t.operator, "POST", "/content-opportunities", { icpKey: "icp1" });
    expect(badBody.statusCode).toBe(400);
    conforms("/content-opportunities", "post", badBody);
    conforms(
      "/content-opportunities",
      "get",
      await call(t.reader, "GET", "/content-opportunities?status=idea"),
    );
  });
});

describe("every operation in the contract has a test (T082)", () => {
  it("lists the operations and finds a conforming response for each", () => {
    // Runs after the describes above in file order; the set is filled by `conforms`.
    const operations: string[] = [];
    for (const [path, item] of Object.entries(
      (
        contract as unknown as {
          doc: { paths: Record<string, Record<string, { operationId?: string }>> };
        }
      ).doc.paths,
    )) {
      for (const [method, op] of Object.entries(item)) {
        if (op && typeof op === "object" && op.operationId)
          operations.push(`${method.toUpperCase()} ${path}`);
      }
    }
    expect(operations).toHaveLength(32);
    expect(operations.filter((o) => !covered.has(o))).toEqual([]);
  });
});
