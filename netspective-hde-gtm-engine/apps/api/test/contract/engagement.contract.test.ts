import type { LightMyRequestResponse } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildIdentityFixture, type IdentityFixture } from "../../test-support/identity-fixture.js";
import { Contract } from "../../test-support/openapi-contract.js";
import { snsSigner } from "../../test-support/sns-signer.js";
import { actorAs, seedCampaign } from "../../test-support/content-http-flow.js";

// Feature 010: real responses are validated against
// specs/010-engagement-reply-intelligence/contracts/engagement.openapi.yaml (tasks T026, T040, T044, T046, T049, T060).
const contract = new Contract("engagement.openapi.yaml", "010-engagement-reply-intelligence");
const TOPIC = "arn:aws:sns:us-east-1:000000000000:ses-events";
let fx: IdentityFixture;
let t: { admin: string; operator: string; reader: string; lead: string };
let n = 0;
beforeEach(async () => {
  fx = await buildIdentityFixture();
  t = {
    admin: (await fx.makeUser("admin@example.org", ["administrator"])).token,
    operator: (await fx.makeUser("operator@example.org", ["gtm_operator"])).token,
    reader: (await fx.makeUser("reader@example.org", ["read_only_executive"])).token,
    lead: (await fx.makeUser("lead@example.org", ["sales_service_lead"])).token,
  };
  fx.db.raw
    .prepare(
      "UPDATE webhook_source SET enabled = 1, sns_topic_arns_json = ? WHERE key = 'ses-events'",
    )
    .run(JSON.stringify([TOPIC]));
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
      "idempotency-key": `engagement-key-${++n}-padding`,
    },
    payload: payload as object | undefined,
  });
const covered = new Set<string>();
const conforms = (path: string, method: string, res: LightMyRequestResponse) => {
  covered.add(`${method.toUpperCase()} ${path}`);
  expect(
    contract.check(path, method, res.statusCode, String(res.headers["content-type"]), res.json()),
    `${method} ${path} ${res.statusCode}: ${res.body.slice(0, 300)}`,
  ).toEqual([]);
};
const postRaw = (key: string, body: string) =>
  fx.app.inject({
    method: "POST",
    url: `/api/v1/webhooks/${key}`,
    headers: { "content-type": "text/plain; charset=UTF-8" },
    payload: body,
  });

describe("webhooks (US1)", () => {
  it("the public ingress conforms for accepted, duplicate, refused, unknown and PHI deliveries", async () => {
    const sign = snsSigner(fx.certificates, () => fx.clock.now);
    const env = sign({
      Message: '{"eventType":"Delivery","mail":{"messageId":"m"}}',
      TopicArn: TOPIC,
      MessageId: "sns-a",
    });
    const ok = await postRaw("ses-events", JSON.stringify(env));
    expect(ok.statusCode, ok.body).toBe(200);
    conforms("/webhooks/{sourceKey}", "post", ok);
    const dup = await postRaw("ses-events", JSON.stringify(env));
    expect(dup.json()).toEqual({ status: "duplicate" });
    conforms("/webhooks/{sourceKey}", "post", dup);
    const bad = await postRaw("ses-events", JSON.stringify({ ...env, Message: "{}" }));
    expect(bad.statusCode).toBe(401);
    conforms("/webhooks/{sourceKey}", "post", bad);
    const unknown = await postRaw("nowhere", "{}");
    expect(unknown.statusCode).toBe(404);
    conforms("/webhooks/{sourceKey}", "post", unknown);
    const phi = await postRaw(
      "ses-events",
      JSON.stringify({
        note: "Patient: Jordan Testcase, MRN: 00123456, admitted for observation.",
      }),
    );
    expect(phi.statusCode).toBe(422);
    conforms("/webhooks/{sourceKey}", "post", phi);
    expect(phi.body).not.toContain("Jordan");
    const big = await postRaw("ses-events", "x".repeat(300_000));
    expect(big.statusCode).toBe(413);
    conforms("/webhooks/{sourceKey}", "post", big);
  });

  it("sources, deliveries and subscriptions conform and never show a secret or a body", async () => {
    const list = await call(t.reader, "GET", "/webhook-sources");
    conforms("/webhook-sources", "get", list);
    expect(list.body).not.toMatch(/WEBHOOK_SECRET_[A-Z]+"?:/);
    const updated = await call(t.admin, "PUT", "/webhook-sources/ses-inbound", {
      enabled: true,
      topicArns: ["arn:aws:sns:us-east-1:000000000000:ses-inbound"],
    });
    expect(updated.statusCode, updated.body).toBe(200);
    conforms("/webhook-sources/{key}", "put", updated);
    const forbidden = await call(t.operator, "PUT", "/webhook-sources/ses-inbound", {
      enabled: false,
    });
    expect(forbidden.statusCode).toBe(403);
    conforms("/webhook-sources/{key}", "put", forbidden);
    const missing = await call(t.admin, "PUT", "/webhook-sources/nowhere", { enabled: false });
    expect(missing.statusCode).toBe(404);
    conforms("/webhook-sources/{key}", "put", missing);
    const noTopic = await call(t.admin, "PUT", "/webhook-sources/ses-inbound", { topicArns: [] });
    expect(noTopic.statusCode).toBe(422);
    conforms("/webhook-sources/{key}", "put", noTopic);

    const sign = snsSigner(fx.certificates, () => fx.clock.now);
    await postRaw("ses-events", JSON.stringify(sign({ Message: "{}", TopicArn: TOPIC })));
    const events = await call(t.operator, "GET", "/webhook-events");
    conforms("/webhook-events", "get", events);
    expect(events.body).not.toContain("raw");

    const confirmation = sign({
      Type: "SubscriptionConfirmation",
      Message: "You have chosen to subscribe.",
      TopicArn: TOPIC,
      SubscribeURL:
        "https://sns.us-east-1.amazonaws.com/?Action=ConfirmSubscription&Token=synthetic",
      Token: "synthetic",
    });
    expect((await postRaw("ses-events", JSON.stringify(confirmation))).statusCode).toBe(200);
    const subs = await call(t.admin, "GET", "/sns-subscriptions");
    conforms("/sns-subscriptions", "get", subs);
    const id = subs.json().items[0].id as string;
    const denied = await call(t.operator, "POST", `/sns-subscriptions/${id}/decision`, {
      decision: "confirm",
    });
    expect(denied.statusCode).toBe(403);
    conforms("/sns-subscriptions/{id}/decision", "post", denied);
    const confirmed = await call(t.admin, "POST", `/sns-subscriptions/${id}/decision`, {
      decision: "confirm",
    });
    expect(confirmed.statusCode, confirmed.body).toBe(200);
    conforms("/sns-subscriptions/{id}/decision", "post", confirmed);
    const again = await call(t.admin, "POST", `/sns-subscriptions/${id}/decision`, {
      decision: "refuse",
    });
    expect(again.statusCode).toBe(409);
    conforms("/sns-subscriptions/{id}/decision", "post", again);
    const nope = await call(t.admin, "POST", "/sns-subscriptions/nope/decision", {
      decision: "refuse",
    });
    expect(nope.statusCode).toBe(404);
    conforms("/sns-subscriptions/{id}/decision", "post", nope);
  });
});

/** An unmatched synthetic reply stored as inbound processing would store it. */
const seedReply = (
  id: string,
  text: string | null = "Who owns sender onboarding on your side?",
  hold: "none" | "held_phi" = "none",
) => {
  const at = fx.clock.now.toISOString();
  fx.db.raw
    .prepare(
      `INSERT INTO webhook_event (id, source_id, delivery_id, received_at, verification, processing, raw_body, kind)
       VALUES (?, 'webhook-source-ses-inbound', ?, ?, 'verified', 'processed', '{}', 'replied')`,
    )
    .run(`we-${id}`, `d-${id}`, at);
  fx.db.raw
    .prepare(
      `INSERT INTO inbound_reply (id, webhook_event_id, match_method, from_address, from_hash, from_other_address,
         subject, new_text, full_text, attachments, auto_submitted, hold, unsubscribe_rule, unsubscribe_rule_version,
         received_at) VALUES (?,?, 'none', 'someone@elsewhere.example', 'hash-someone', 0, ?, ?, ?, 0, 0,
         ?, 'not_matched', 'unsubscribe-rules-1', ?)`,
    )
    .run(id, `we-${id}`, text === null ? null : "Re: hello", text, text, hold, at);
};

describe("replies (US3)", () => {
  it("the inbox, a reply, mark read and manual link conform", async () => {
    seedReply("r1");
    const list = await call(t.reader, "GET", "/replies?filter=unmatched");
    expect(list.statusCode, list.body).toBe(200);
    expect(list.json().items).toHaveLength(1);
    conforms("/replies", "get", list);
    const one = await call(t.reader, "GET", "/replies/r1");
    conforms("/replies/{id}", "get", one);
    expect(one.json()).not.toHaveProperty("fromAddress");
    const missing = await call(t.reader, "GET", "/replies/nope");
    expect(missing.statusCode).toBe(404);
    conforms("/replies/{id}", "get", missing);
    const readDenied = await call(t.reader, "POST", "/replies/r1/read");
    expect(readDenied.statusCode).toBe(403);
    conforms("/replies/{id}/read", "post", readDenied);
    const read = await call(t.operator, "POST", "/replies/r1/read");
    expect(read.statusCode, read.body).toBe(200);
    conforms("/replies/{id}/read", "post", read);
    const readMissing = await call(t.operator, "POST", "/replies/nope/read");
    expect(readMissing.statusCode).toBe(404);
    conforms("/replies/{id}/read", "post", readMissing);
    const noMessage = await call(t.operator, "POST", "/replies/r1/link", { messageId: "nope" });
    expect(noMessage.statusCode).toBe(404);
    conforms("/replies/{id}/link", "post", noMessage);
    const linkDenied = await call(t.reader, "POST", "/replies/r1/link", { messageId: "nope" });
    expect(linkDenied.statusCode).toBe(403);
    conforms("/replies/{id}/link", "post", linkDenied);
  });

  it("classification and the opt-out review conform", async () => {
    seedReply("r2");
    const hand = await call(t.operator, "POST", "/replies/r2/analyses", { category: "question" });
    expect(hand.statusCode, hand.body).toBe(201);
    conforms("/replies/{id}/analyses", "post", hand);
    // The fixture's fake model has no script: the assistant is unavailable.
    const ai = await call(t.operator, "POST", "/replies/r2/analyses", {});
    expect(ai.statusCode).toBe(503);
    expect(ai.json().codes).toContain("ai_unavailable");
    conforms("/replies/{id}/analyses", "post", ai);
    const denied = await call(t.reader, "POST", "/replies/r2/analyses", { category: "other" });
    expect(denied.statusCode).toBe(403);
    conforms("/replies/{id}/analyses", "post", denied);
    const missing = await call(t.operator, "POST", "/replies/nope/analyses", { category: "other" });
    expect(missing.statusCode).toBe(404);
    conforms("/replies/{id}/analyses", "post", missing);
    seedReply("r3", null, "held_phi");
    const held = await call(t.operator, "POST", "/replies/r3/analyses", {});
    expect(held.statusCode).toBe(409);
    conforms("/replies/{id}/analyses", "post", held);

    const none = await call(t.operator, "POST", "/replies/r2/optout-review", {
      decision: "dismiss",
    });
    expect(none.statusCode).toBe(404);
    conforms("/replies/{id}/optout-review", "post", none);
    fx.db.raw
      .prepare("INSERT INTO optout_review (id, reply_id, status) VALUES ('ov1', 'r2', 'pending')")
      .run();
    const reviewDenied = await call(t.reader, "POST", "/replies/r2/optout-review", {
      decision: "confirm",
    });
    expect(reviewDenied.statusCode).toBe(403);
    conforms("/replies/{id}/optout-review", "post", reviewDenied);
    const confirmed = await call(t.operator, "POST", "/replies/r2/optout-review", {
      decision: "confirm",
    });
    expect(confirmed.statusCode, confirmed.body).toBe(200);
    expect(confirmed.json().optOutReview).toBe("confirmed");
    conforms("/replies/{id}/optout-review", "post", confirmed);
    const again = await call(t.operator, "POST", "/replies/r2/optout-review", {
      decision: "dismiss",
    });
    expect(again.statusCode).toBe(409);
    conforms("/replies/{id}/optout-review", "post", again);
  });
});

describe("engagement history (US4)", () => {
  it("the account and contact histories conform", async () => {
    await seedCampaign(fx);
    const accountId = (
      fx.db.raw.prepare("SELECT id FROM account LIMIT 1").get() as { id: string } | undefined
    )?.id;
    expect(accountId).toBeTruthy();
    const contactId = (
      fx.db.raw.prepare("SELECT id FROM contact LIMIT 1").get() as { id: string } | undefined
    )?.id;
    const at = fx.clock.now.toISOString();
    fx.db.raw
      .prepare(
        `INSERT INTO engagement_event (id, account_id, contact_id, category, kind, strength, reliable, weights_version,
           source_type, source_ref, occurred_at, recorded_at)
         VALUES ('ee1', ?, ?, 'first_party_digital', 'replied', 80, 1, 'engagement-weights-1', 'reply', 'r-x', ?, ?)`,
      )
      .run(accountId!, contactId ?? null, at, at);
    const ok = await call(
      t.reader,
      "GET",
      `/accounts/${accountId}/engagement?category=first_party_digital`,
    );
    expect(ok.statusCode, ok.body).toBe(200);
    expect(ok.json().items).toHaveLength(1);
    conforms("/accounts/{id}/engagement", "get", ok);
    const missing = await call(t.reader, "GET", "/accounts/nope/engagement");
    expect(missing.statusCode).toBe(404);
    conforms("/accounts/{id}/engagement", "get", missing);
    const bad = await call(t.reader, "GET", `/accounts/${accountId}/engagement?kind=made_up`);
    expect(bad.statusCode).toBe(400);
    if (contactId) {
      const c = await call(t.reader, "GET", `/contacts/${contactId}/engagement`);
      expect(c.statusCode, c.body).toBe(200);
      conforms("/contacts/{id}/engagement", "get", c);
    }
    const cMissing = await call(t.reader, "GET", "/contacts/nope/engagement");
    expect(cMissing.statusCode).toBe(404);
    conforms("/contacts/{id}/engagement", "get", cMissing);
    const noAuth = await call(null, "GET", `/accounts/${accountId}/engagement`);
    expect(noAuth.statusCode).toBe(401);
  });
});

describe("buyer statements (US6)", () => {
  it("an extract decision conforms", async () => {
    seedReply("r5");
    const at = fx.clock.now.toISOString();
    fx.db.raw
      .prepare(
        `INSERT INTO reply_analysis (id, reply_id, source, category, injection_suspected, set_by, created_at)
         VALUES ('an5', 'r5', 'operator', 'interested', 0, 'operator-x', ?)`,
      )
      .run(at);
    fx.db.raw
      .prepare(
        `INSERT INTO reply_extract (id, analysis_id, reply_id, kind, text, quote, status)
         VALUES ('ex5', 'an5', 'r5', 'owner', 'Owner named', 'Who owns sender onboarding', 'suggested')`,
      )
      .run();
    const denied = await call(t.reader, "POST", "/reply-extracts/ex5/decision", {
      decision: "reject",
    });
    expect(denied.statusCode).toBe(403);
    conforms("/reply-extracts/{id}/decision", "post", denied);
    const unmatched = await call(t.operator, "POST", "/reply-extracts/ex5/decision", {
      decision: "confirm",
    });
    expect(unmatched.statusCode).toBe(409);
    conforms("/reply-extracts/{id}/decision", "post", unmatched);
    const phi = await call(t.operator, "POST", "/reply-extracts/ex5/decision", {
      decision: "confirm",
      text: "Patient: Jordan Testcase, MRN: 00123456",
    });
    expect(phi.statusCode).toBe(422);
    conforms("/reply-extracts/{id}/decision", "post", phi);
    const ok = await call(t.operator, "POST", "/reply-extracts/ex5/decision", {
      decision: "reject",
      reason: "Not specific",
    });
    expect(ok.statusCode, ok.body).toBe(200);
    conforms("/reply-extracts/{id}/decision", "post", ok);
    const missing = await call(t.operator, "POST", "/reply-extracts/nope/decision", {
      decision: "reject",
    });
    expect(missing.statusCode).toBe(404);
    conforms("/reply-extracts/{id}/decision", "post", missing);
  });
});

/** A reply matched to a freshly sent campaign message and classified "interested". */
async function draftableReply(id: string) {
  const { campaign } = await seedCampaign(fx);
  const submitted = fx.campaigns.campaigns.submit(actorAs(fx, "gtm_operator"), campaign.id);
  if (submitted.state !== "approved")
    fx.campaigns.campaigns.decide(
      actorAs(fx, "campaign_approver", "approver-seed-2"),
      campaign.id,
      {
        decision: "approve",
      },
    );
  fx.campaigns.send.queue(actorAs(fx, "gtm_operator"), campaign.id);
  fx.campaigns.send.release();
  const queued = fx.db.raw.prepare("SELECT id FROM message WHERE state = 'queued'").all() as {
    id: string;
  }[];
  for (const q of queued) await fx.campaigns.send.send(q.id);
  const m = fx.db.raw
    .prepare(
      `SELECT m.id, r.account_id, r.contact_id FROM message m JOIN campaign_recipient r ON r.id = m.campaign_recipient_id
       WHERE m.state = 'sent' LIMIT 1`,
    )
    .get() as { id: string; account_id: string; contact_id: string };
  seedReply(id);
  fx.db.raw
    .prepare(
      "UPDATE inbound_reply SET message_id = ?, account_id = ?, contact_id = ?, match_method = 'manual', linked_by = 'seed' WHERE id = ?",
    )
    .run(m.id, m.account_id, m.contact_id, id);
  fx.db.raw
    .prepare(
      `INSERT INTO reply_analysis (id, reply_id, source, category, injection_suspected, set_by, created_at)
       VALUES (?,?, 'operator', 'interested', 0, 'seed', ?)`,
    )
    .run(`an-${id}`, id, fx.clock.now.toISOString());
}
const HAND = [
  { id: "s1", kind: "substantive", text: "Rejection review is where sender onboarding slows." },
];

describe("reply drafts (US5)", () => {
  it("create, read, save, approve, send and cancel conform", async () => {
    await draftableReply("rd1");
    seedReply("rd-unmatched");
    const notAllowed = await call(t.operator, "POST", "/replies/rd-unmatched/drafts", {
      statements: HAND,
    });
    expect(notAllowed.statusCode).toBe(409);
    conforms("/replies/{id}/drafts", "post", notAllowed);
    const denied = await call(t.reader, "POST", "/replies/rd1/drafts", { statements: HAND });
    expect(denied.statusCode).toBe(403);
    conforms("/replies/{id}/drafts", "post", denied);
    const missing = await call(t.operator, "POST", "/replies/nope/drafts", { statements: HAND });
    expect(missing.statusCode).toBe(404);
    conforms("/replies/{id}/drafts", "post", missing);
    const ai = await call(t.operator, "POST", "/replies/rd1/drafts", {});
    expect(ai.statusCode).toBe(503);
    conforms("/replies/{id}/drafts", "post", ai);
    const created = await call(t.operator, "POST", "/replies/rd1/drafts", { statements: HAND });
    expect(created.statusCode, created.body).toBe(201);
    conforms("/replies/{id}/drafts", "post", created);
    const id = created.json().id as string;

    const got = await call(t.reader, "GET", `/reply-drafts/${id}`);
    conforms("/reply-drafts/{id}", "get", got);
    const gone = await call(t.reader, "GET", "/reply-drafts/nope");
    expect(gone.statusCode).toBe(404);
    conforms("/reply-drafts/{id}", "get", gone);

    const saved = await call(t.operator, "PUT", `/reply-drafts/${id}`, {
      statements: [...HAND, { id: "s2", kind: "question", text: "Who else should join?" }],
      lockNo: created.json().lockNo,
    });
    expect(saved.statusCode, saved.body).toBe(200);
    conforms("/reply-drafts/{id}", "put", saved);
    const stale = await call(t.operator, "PUT", `/reply-drafts/${id}`, {
      statements: HAND,
      lockNo: 1,
    });
    expect(stale.statusCode).toBe(409);
    conforms("/reply-drafts/{id}", "put", stale);
    const badBody = await call(t.operator, "PUT", `/reply-drafts/${id}`, {
      statements: [],
      lockNo: 1,
    });
    expect(badBody.statusCode).toBe(400);

    const notApprover = await call(t.operator, "POST", `/reply-drafts/${id}/approve`, {
      versionNo: 2,
    });
    expect(notApprover.statusCode).toBe(403);
    conforms("/reply-drafts/{id}/approve", "post", notApprover);
    const wrongVersion = await call(t.lead, "POST", `/reply-drafts/${id}/approve`, {
      versionNo: 1,
    });
    expect(wrongVersion.statusCode).toBe(409);
    conforms("/reply-drafts/{id}/approve", "post", wrongVersion);
    const unapprovedSend = await call(t.lead, "POST", `/reply-drafts/${id}/send`);
    expect(unapprovedSend.statusCode).toBe(409);
    conforms("/reply-drafts/{id}/send", "post", unapprovedSend);
    const approved = await call(t.lead, "POST", `/reply-drafts/${id}/approve`, { versionNo: 2 });
    expect(approved.statusCode, approved.body).toBe(200);
    conforms("/reply-drafts/{id}/approve", "post", approved);
    const sendDenied = await call(t.operator, "POST", `/reply-drafts/${id}/send`);
    expect(sendDenied.statusCode).toBe(403);
    conforms("/reply-drafts/{id}/send", "post", sendDenied);
    const sent = await call(t.lead, "POST", `/reply-drafts/${id}/send`);
    expect(sent.statusCode, sent.body).toBe(200);
    expect(sent.json().state).toBe("sent");
    conforms("/reply-drafts/{id}/send", "post", sent);
    const cancelSent = await call(t.operator, "POST", `/reply-drafts/${id}/cancel`);
    expect(cancelSent.statusCode).toBe(409);
    conforms("/reply-drafts/{id}/cancel", "post", cancelSent);

    const second = await call(t.operator, "POST", "/replies/rd1/drafts", { statements: HAND });
    expect(second.statusCode, second.body).toBe(201);
    const cancelDenied = await call(t.reader, "POST", `/reply-drafts/${second.json().id}/cancel`);
    expect(cancelDenied.statusCode).toBe(403);
    conforms("/reply-drafts/{id}/cancel", "post", cancelDenied);
    const cancelled = await call(t.operator, "POST", `/reply-drafts/${second.json().id}/cancel`);
    expect(cancelled.statusCode, cancelled.body).toBe(200);
    conforms("/reply-drafts/{id}/cancel", "post", cancelled);
  });
});

describe("every operation (T060)", () => {
  it("has at least one conforming real response for each of the 21 operations", () => {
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
    expect(operations).toHaveLength(21);
    expect(operations.filter((o) => !covered.has(o))).toEqual([]);
  });
});
