import { createSign, generateKeyPairSync } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { hmacSignature, snsCanonicalString, type SnsEnvelope } from "@gtm/domain";
import { FakeCertificates } from "@gtm/providers";
import { loadConfig } from "../src/config/index.js";
import { buildRepliesStack } from "../src/replies-stack.js";
import { registerEngagementHandlers } from "../src/worker/engagement-handlers.js";
import { Worker } from "../src/worker/bootstrap.js";
import { HandlerRegistry } from "../src/worker/registry.js";
import { approvedCampaign } from "./campaign-flow.js";
import type { ContentHarnessOptions } from "./content-harness.js";
import { HASH_KEY } from "./offers-harness.js";

// The engagement and reply stack on top of the content harness (feature 010 tests, task T018): an approved
// campaign sent through the fake provider (so messages have a thread reference), synthetic webhook sources
// (an HMAC events source, an HMAC inbound source, and the two SES sources over SNS), helpers that sign
// deliveries with a shared secret or with an SNS key generated here, and a worker for the processing jobs.
// Synthetic data only; nothing calls AWS.

export const FIXTURES = join(import.meta.dirname, "../../../tests/fixtures/replies");
export const SECRET = "w".repeat(40);
export const PREVIOUS = "p".repeat(40);
export const EVENTS_TOPIC = "arn:aws:sns:us-east-1:000000000000:ses-events";
export const INBOUND_TOPIC = "arn:aws:sns:us-east-1:000000000000:ses-inbound";
export const CERT_URL = "https://sns.us-east-1.amazonaws.com/SimpleNotificationService-test.pem";

export interface EngagementHarnessOptions extends ContentHarnessOptions {
  replyAi?: boolean;
}

export async function buildEngagementHarness(options: EngagementHarnessOptions = {}) {
  const flow = await approvedCampaign(options);
  const { h, c, ids } = flow;
  h.send.queue(h.lead(), c.id);
  await h.runSends();

  const base = loadConfig({
    NODE_ENV: "test",
    DATABASE_URL: "postgres://gtm:x@localhost:5432/gtm",
    WEBHOOK_SECRET_FAKE_EVENTS: SECRET,
    WEBHOOK_PREVIOUS_SECRET_FAKE_EVENTS: PREVIOUS,
    WEBHOOK_SECRET_FAKE_INBOUND: SECRET,
    WEBHOOK_RATE_PER_MINUTE: "50",
  });
  // Replies hash sender addresses with the same key the harness used for contacts.
  const config = {
    ...base,
    suppressionHashKey: HASH_KEY,
    replies: { ...base.replies, ai: options.replyAi ?? true },
  };
  const certificates = new FakeCertificates();
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  certificates.register(CERT_URL, publicKey.export({ type: "spki", format: "pem" }).toString());

  const at = h.now().toISOString();
  const src = h.db.raw.prepare(
    `INSERT INTO webhook_source (id, key, source_type, verification_mode, secret_ref, previous_secret_ref,
       previous_secret_until, window_seconds, max_body_bytes, enabled, created_by, created_at, updated_at)
     VALUES (?,?,?, 'hmac_sha256', ?, ?, ?, 300, ?, 1, 'test', ?, ?)`,
  );
  src.run(
    "src-fake-events",
    "fake-events",
    "generic_events",
    "WEBHOOK_SECRET_FAKE_EVENTS",
    "WEBHOOK_PREVIOUS_SECRET_FAKE_EVENTS",
    new Date(h.now().getTime() + 86_400_000).toISOString(),
    65_536,
    at,
    at,
  );
  src.run(
    "src-fake-inbound",
    "fake-inbound",
    "generic_inbound",
    "WEBHOOK_SECRET_FAKE_INBOUND",
    null,
    null,
    65_536,
    at,
    at,
  );
  h.db.raw
    .prepare("UPDATE webhook_source SET enabled = 1, sns_topic_arns_json = ? WHERE key = ?")
    .run(JSON.stringify([EVENTS_TOPIC]), "ses-events");
  h.db.raw
    .prepare("UPDATE webhook_source SET enabled = 1, sns_topic_arns_json = ? WHERE key = ?")
    .run(JSON.stringify([INBOUND_TOPIC]), "ses-inbound");

  const replies = buildRepliesStack({
    db: h.db,
    config,
    jobs: h.jobs,
    certificates,
    gateway: h.gateway,
    email: h.email,
    now: h.now,
  });
  const registry = new HandlerRegistry();
  registerEngagementHandlers(registry, { stack: replies });
  const silent = { warn: () => undefined, error: () => undefined, info: () => undefined } as never;
  const worker = new Worker({ service: h.jobs, registry, logger: silent });

  let seq = 0;
  const unix = () => String(Math.floor(h.now().getTime() / 1000));
  /** Post a body to an HMAC source, signed with the shared secret unless told otherwise. */
  const postHmac = (
    sourceKey: string,
    body: string,
    over: {
      deliveryId?: string;
      secret?: string;
      timestamp?: string;
      signature?: string | null;
    } = {},
  ) => {
    const timestamp = over.timestamp ?? unix();
    const signature =
      over.signature === null
        ? undefined
        : (over.signature ?? hmacSignature(over.secret ?? SECRET, timestamp, body));
    return replies.ingress.receive({
      sourceKey,
      headers: {
        "content-type": "application/json",
        "x-webhook-delivery-id": over.deliveryId ?? `delivery-${++seq}`,
        "x-webhook-timestamp": timestamp,
        ...(signature ? { "x-webhook-signature": signature } : {}),
      },
      rawBody: body,
    });
  };
  /** An SNS envelope signed with the generated key (or not, when `sign` is false). */
  const snsEnvelope = (
    over: Partial<SnsEnvelope> & { Message: string },
    sign = true,
  ): SnsEnvelope => {
    const unsigned = {
      Type: "Notification",
      MessageId: `sns-${++seq}`,
      TopicArn: EVENTS_TOPIC,
      Timestamp: h.now().toISOString(),
      SignatureVersion: "2",
      Signature: "unsigned",
      SigningCertURL: CERT_URL,
      ...over,
    } as SnsEnvelope;
    if (!sign) return unsigned;
    const s = createSign("RSA-SHA256");
    s.update(snsCanonicalString(unsigned), "utf8");
    return { ...unsigned, Signature: s.sign(privateKey, "base64") };
  };
  const postSns = (sourceKey: string, envelope: SnsEnvelope, raw?: string) =>
    replies.ingress.receive({
      sourceKey,
      headers: {
        "content-type": "text/plain; charset=UTF-8",
        "x-amz-sns-message-type": envelope.Type,
      },
      rawBody: raw ?? JSON.stringify(envelope),
    });
  /** An SES event fixture for the first sent message (or another provider message id). */
  const sesEvent = (file: string, providerMessageId = h.email.sent[0]!.providerMessageId) =>
    readFileSync(join(FIXTURES, "ses-events", `${file}.json`), "utf8").replaceAll(
      "$PROVIDER_MESSAGE_ID",
      providerMessageId,
    );
  /** Run every due processing job. */
  const runJobs = () => worker.runOnce();

  const REPLY_OUTPUTS = (
    JSON.parse(readFileSync(join(FIXTURES, "model-outputs.json"), "utf8")) as {
      outputs: Record<string, unknown>;
    }
  ).outputs;
  /** Script the fake model to answer every Reply Agent call with one fixture output. */
  const scriptReply = (key: string, replyId: string, claimId = "claim-missing") => {
    h.llmRules.length = 0;
    h.llmRules.push({
      task: key.startsWith("draft") ? "synthesis" : "extraction",
      whenTextIncludes: [""],
      repeat: true,
      respond: JSON.parse(
        JSON.stringify(REPLY_OUTPUTS[key])
          .replaceAll("$REPLY", replyId)
          .replaceAll("$CLAIM", claimId),
      ),
    });
  };
  /** Post a raw MIME reply to the fake inbound source and process it; returns the new reply's id. */
  const receiveReply = async (mime: string) => {
    const before = count("inbound_reply");
    await postHmac("fake-inbound", mime);
    await runJobs();
    const rows = h.db.raw.prepare("SELECT id FROM inbound_reply ORDER BY rowid").all() as {
      id: string;
    }[];
    if (rows.length === before) throw new Error("no reply was stored");
    return rows[rows.length - 1]!.id;
  };

  const count = (table: string, where = "1=1") =>
    (h.db.raw.prepare(`SELECT count(*) n FROM ${table} WHERE ${where}`).get() as { n: number }).n;

  return {
    ...flow,
    h,
    c,
    ids,
    replies,
    config,
    certificates,
    postHmac,
    snsEnvelope,
    postSns,
    sesEvent,
    runJobs,
    count,
    scriptReply,
    receiveReply,
  };
}

export type EngagementHarness = Awaited<ReturnType<typeof buildEngagementHarness>>;
