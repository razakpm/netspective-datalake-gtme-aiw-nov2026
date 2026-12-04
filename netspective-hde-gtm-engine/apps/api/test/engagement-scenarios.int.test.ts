import { readFileSync } from "node:fs";
import { join } from "node:path";
import { hmacSignature } from "@gtm/domain";
import { afterEach, describe, expect, it } from "vitest";
import { checkSuppression } from "../src/modules/contacts/index.js";
import { registerEngagementHandlers } from "../src/worker/engagement-handlers.js";
import { Worker } from "../src/worker/bootstrap.js";
import { HandlerRegistry } from "../src/worker/registry.js";
import { actorAs, seedCampaign } from "../test-support/content-http-flow.js";
import { buildIdentityFixture, type IdentityFixture } from "../test-support/identity-fixture.js";

// Feature 010 task T057: the four acceptance criteria and the whole northvale-hie chain, through the real routes
// over synthetic data (fake email provider, fake webhook sources signed with a synthetic secret, fake model).
const FIXTURES = join(import.meta.dirname, "../../../tests/fixtures/replies");
const SECRET = "w".repeat(40);
let fx: IdentityFixture;
afterEach(async () => {
  await fx?.app.close();
});

async function setup(replyAi = true) {
  fx = await buildIdentityFixture({ replyAi });
  const at = fx.clock.now.toISOString();
  const src = fx.db.raw.prepare(
    `INSERT INTO webhook_source (id, key, source_type, verification_mode, secret_ref, window_seconds, max_body_bytes,
       enabled, created_by, created_at, updated_at) VALUES (?,?,?, 'hmac_sha256', ?, 300, 65536, 1, 'test', ?, ?)`,
  );
  src.run("src-fake-events", "fake-events", "generic_events", "WEBHOOK_SECRET_FAKE_EVENTS", at, at);
  src.run(
    "src-fake-inbound",
    "fake-inbound",
    "generic_inbound",
    "WEBHOOK_SECRET_FAKE_INBOUND",
    at,
    at,
  );
  const users = {
    admin: await fx.makeUser("admin@example.org", ["administrator"]),
    operator: await fx.makeUser("operator@example.org", ["gtm_operator"]),
    lead: await fx.makeUser("lead@example.org", ["sales_service_lead"]),
  };
  // A campaign message sent to northvale-hie through the fake provider.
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
  for (const { id } of fx.db.raw.prepare("SELECT id FROM message WHERE state = 'queued'").all() as {
    id: string;
  }[])
    await fx.campaigns.send.send(id);
  const sent = fx.db.raw
    .prepare(
      `SELECT m.id, m.thread_ref, m.provider_message_id, m.subject, r.account_id, r.contact_id, c.email_hash,
         c.business_email
       FROM message m JOIN campaign_recipient r ON r.id = m.campaign_recipient_id JOIN contact c ON c.id = r.contact_id
       WHERE m.state = 'sent' LIMIT 1`,
    )
    .get() as Record<string, string>;
  const registry = new HandlerRegistry();
  registerEngagementHandlers(registry, { stack: fx.replies });
  const silent = { warn: () => undefined, error: () => undefined, info: () => undefined } as never;
  const worker = new Worker({ service: fx.jobs, registry, logger: silent });
  let seq = 0;
  const deliver = (key: string, body: string, over: { id?: string; secret?: string } = {}) => {
    const ts = String(Math.floor(fx.clock.now.getTime() / 1000));
    return fx.app.inject({
      method: "POST",
      url: `/api/v1/webhooks/${key}`,
      headers: {
        "content-type": "text/plain",
        "x-webhook-delivery-id": over.id ?? `d-${++seq}`,
        "x-webhook-timestamp": ts,
        "x-webhook-signature": hmacSignature(over.secret ?? SECRET, ts, body),
      },
      payload: body,
    });
  };
  let keyN = 0;
  const api = (token: string, method: "GET" | "POST" | "PUT", url: string, payload?: unknown) =>
    fx.app.inject({
      method,
      url: `/api/v1${url}`,
      headers: {
        authorization: `Bearer ${token}`,
        "idempotency-key": `scenario-key-${++keyN}-pad`,
      },
      payload: payload as object | undefined,
    });
  const mime = (text: string, extra: string[] = []) =>
    [
      `From: Alex Interop <${sent["business_email"]}>`,
      "To: Netspective <team@mail.netspective.example>",
      `Subject: Re: ${sent["subject"]}`,
      `Message-ID: <scenario-${++seq}@northvale-hie.example>`,
      `In-Reply-To: ${sent["thread_ref"]}`,
      `References: ${sent["thread_ref"]}`,
      ...extra,
      "MIME-Version: 1.0",
      'Content-Type: text/plain; charset="utf-8"',
      "",
      text,
    ].join("\r\n");
  const suppressed = () =>
    fx.db.transaction((tx) => checkSuppression(tx, { emailHash: sent["email_hash"]! })).suppressed;
  const count = (table: string, where = "1=1") =>
    (fx.db.raw.prepare(`SELECT count(*) n FROM ${table} WHERE ${where}`).get() as { n: number }).n;
  return { users, sent, worker, deliver, api, mime, suppressed, count };
}
const sesEvent = (file: string, providerMessageId: string) =>
  readFileSync(join(FIXTURES, "ses-events", `${file}.json`), "utf8").replaceAll(
    "$PROVIDER_MESSAGE_ID",
    providerMessageId,
  );

describe("feature 010 acceptance criteria", () => {
  it("an invalid signature is rejected and logged, never processed", async () => {
    const s = await setup();
    const r = await s.deliver("fake-events", sesEvent("delivery", s.sent["provider_message_id"]!), {
      secret: "x".repeat(40),
    });
    expect(r.statusCode).toBe(401);
    expect(r.json().codes).toEqual(["signature_invalid"]);
    expect(s.count("webhook_event", "verification = 'failed' AND processing = 'ignored'")).toBe(1);
    expect(s.count("audit_event", "action = 'webhook.receive' AND outcome = 'denied'")).toBe(1);
    await s.worker.runOnce();
    expect(s.count("delivery_event")).toBe(0);
  });

  it("a duplicate delivery is processed once", async () => {
    const s = await setup();
    const body = sesEvent("delivery", s.sent["provider_message_id"]!);
    expect((await s.deliver("fake-events", body, { id: "same" })).json()).toEqual({
      status: "accepted",
    });
    expect((await s.deliver("fake-events", body, { id: "same" })).json()).toEqual({
      status: "duplicate",
    });
    await s.worker.runOnce();
    expect(s.count("delivery_event")).toBe(1);
    expect(s.count("engagement_event", "kind = 'delivered'")).toBe(1);
  });

  it("'please remove me' suppresses the contact with the assistant off", async () => {
    const s = await setup(false);
    expect((await s.deliver("fake-inbound", s.mime("Please remove me."))).statusCode).toBe(200);
    await s.worker.runOnce();
    expect(s.suppressed()).toBe(true);
    expect(s.count("ai_invocation")).toBe(0);
    expect(s.count("outbox_event", "type = 'message.unsubscribed'")).toBe(1);
  });

  it("a patient-like reply never reaches the model", async () => {
    const s = await setup();
    const r = await s.deliver(
      "fake-inbound",
      s.mime("Patient: Jordan Testcase, MRN: 00123456, admitted for observation."),
    );
    expect(r.statusCode).toBe(422);
    expect(r.body).not.toContain("Jordan");
    await s.worker.runOnce();
    expect(s.count("inbound_reply")).toBe(0);
    expect(s.count("ai_invocation")).toBe(0);
  });
});

describe("the northvale-hie chain", () => {
  it("sent, delivered, replied, confirmed, answered once in the thread, and one history", async () => {
    const s = await setup();
    const { admin, operator, lead } = s.users;
    await s.deliver("fake-events", sesEvent("delivery", s.sent["provider_message_id"]!));
    await s.deliver(
      "fake-inbound",
      s.mime(
        "Thanks, this is useful. Our integration lead Sam Pilot owns the rejection review.\nCould we book a session next month?",
      ),
    );
    await s.worker.runOnce();
    const inbox = await s.api(operator.token, "GET", "/replies?filter=unread");
    expect(inbox.statusCode).toBe(200);
    const replyId = inbox.json().items[0].id as string;

    // The assistant suggests; a person confirms what the buyer said.
    const outputs = JSON.parse(readFileSync(join(FIXTURES, "model-outputs.json"), "utf8")) as {
      outputs: Record<string, unknown>;
    };
    fx.workshopRules.push({
      task: "extraction",
      whenTextIncludes: [""],
      repeat: true,
      respond: JSON.parse(
        JSON.stringify(outputs.outputs["interested"]).replaceAll("$REPLY", replyId),
      ),
    });
    const classified = await s.api(operator.token, "POST", `/replies/${replyId}/analyses`, {});
    expect(classified.statusCode, classified.body).toBe(201);
    const owner = (classified.json().extracts as { id: string; kind: string }[]).find(
      (e) => e.kind === "owner",
    )!;
    const confirmed = await s.api(operator.token, "POST", `/reply-extracts/${owner.id}/decision`, {
      decision: "confirm",
    });
    expect(confirmed.statusCode, confirmed.body).toBe(200);
    expect(
      s.count(
        "signal",
        "evidence_status = 'buyer_confirmed' AND type_key = 'buyer_reply_statement'",
      ),
    ).toBe(1);

    // A draft by hand, approved by the lead, sent once in the thread.
    const created = await s.api(operator.token, "POST", `/replies/${replyId}/drafts`, {
      statements: [
        {
          id: "s1",
          kind: "substantive",
          text: "Rejection review is where sender onboarding slows.",
        },
        { id: "s2", kind: "cta", text: "Would a working session next month help?" },
      ],
    });
    expect(created.statusCode, created.body).toBe(201);
    const draftId = created.json().id as string;
    expect((await s.api(operator.token, "POST", `/reply-drafts/${draftId}/send`)).statusCode).toBe(
      403,
    );
    expect(
      (await s.api(lead.token, "POST", `/reply-drafts/${draftId}/approve`, { versionNo: 1 }))
        .statusCode,
    ).toBe(200);
    const before = fx.email.sent.length;
    const sentReply = await s.api(lead.token, "POST", `/reply-drafts/${draftId}/send`);
    expect(sentReply.statusCode, sentReply.body).toBe(200);
    expect(sentReply.json().state).toBe("sent");
    await s.api(lead.token, "POST", `/reply-drafts/${draftId}/send`);
    const out = fx.email.sent.slice(before);
    expect(out).toHaveLength(1);
    expect(out[0]!.subject).toBe(`Re: ${s.sent["subject"]}`);
    expect(out[0]!.headers["In-Reply-To"]).toMatch(/^<scenario-\d+@northvale-hie\.example>$/);

    // One history: sent (projected), delivered (webhook), replied (reply).
    fx.replies.projector.run();
    const history = await s.api(admin.token, "GET", `/accounts/${s.sent["account_id"]}/engagement`);
    expect(history.statusCode).toBe(200);
    const kinds = (history.json().items as { kind: string }[]).map((i) => i.kind);
    for (const k of ["sent", "delivered", "replied"]) expect(kinds, k).toContain(k);
    // Events and audit for each step, with no body, quote, subject or address.
    for (const type of [
      "message.replied",
      "reply.classified",
      "buyer_statement.confirmed",
      "reply.sent",
    ])
      expect(s.count("outbox_event", `type = '${type}'`), type).toBeGreaterThanOrEqual(1);
    const trail = JSON.stringify(
      fx.db.raw
        .prepare(
          "SELECT * FROM audit_event WHERE action LIKE 'reply%' OR action LIKE 'webhook%' OR action LIKE 'engagement%'",
        )
        .all(),
    );
    const events = JSON.stringify(
      fx.db.raw
        .prepare(
          "SELECT payload FROM outbox_event WHERE type LIKE 'reply%' OR type LIKE 'message.%' OR type LIKE 'buyer%' OR type LIKE 'engagement%'",
        )
        .all(),
    );
    for (const secret of [
      "Sam Pilot",
      "rejection review",
      s.sent["business_email"]!,
      "Rejection review",
    ]) {
      expect(trail).not.toContain(secret);
      expect(events).not.toContain(secret);
    }
  });
});
