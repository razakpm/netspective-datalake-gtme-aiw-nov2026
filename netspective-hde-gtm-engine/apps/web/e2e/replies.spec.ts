import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";

// Feature 010 task T058: the campaign message sent in content.spec.ts (the specs run one at a time, in order) is
// answered through the fake inbound source; the reply appears in the inbox, matched by the thread; a person
// classifies it, drafts an answer and a lead approves it. content.spec.ts ends with the recipient unsubscribing,
// so sending is refused with the reason and nothing goes out: the gate re-checks the contact at send time. (The
// successful send-once path runs in apps/api/test/engagement-scenarios.int.test.ts.) Signing in through an
// identity provider is outside this test, so the staff steps use tokens, as in the other browser tests.
// Run on request with `pnpm test:e2e`.
const API = "http://127.0.0.1:3999/api/v1";
const SECRET = "w".repeat(40); // The fixture's synthetic secret for the fake inbound source.
const runtime = (file: string) =>
  readFileSync(join(import.meta.dirname, ".runtime", file), "utf8").trim();

test("a reply to a campaign message is triaged, and the answer is refused for an unsubscribed contact", async ({
  request,
}) => {
  const { campaignId } = JSON.parse(runtime("content.json")) as { campaignId: string };
  const as = (file: string) => ({ authorization: `Bearer ${runtime(file)}` });
  let n = 0;
  const post = (file: string, path: string, data: unknown = {}) =>
    request.post(`${API}${path}`, {
      headers: { ...as(file), "idempotency-key": `e2e-replies-${++n}-pad` },
      data,
    });

  const messages = await request.get(`${API}/campaigns/${campaignId}/messages`, {
    headers: as("operator-token.txt"),
  });
  const message = (
    (await messages.json()) as {
      items: { state: string; subject: string; providerMessageId: string | null }[];
    }
  ).items[0]!;
  expect(message.state).toBe("sent");
  const thread = `<${message.providerMessageId}@fake.example>`;
  const mime = [
    "From: Alex Interop <alex.interop@northvale-hie.example>",
    "To: Netspective <team@mail.netspective.example>",
    `Subject: Re: ${message.subject}`,
    "Message-ID: <e2e-reply-1@northvale-hie.example>",
    `In-Reply-To: ${thread}`,
    `References: ${thread}`,
    "MIME-Version: 1.0",
    'Content-Type: text/plain; charset="utf-8"',
    "",
    "Thanks, this is useful. Could we book a session next month?",
  ].join("\r\n");
  const ts = String(Math.floor(Date.now() / 1000));
  const delivered = await request.post(`${API}/webhooks/fake-inbound`, {
    headers: {
      "content-type": "text/plain",
      "x-webhook-delivery-id": "e2e-reply-1",
      "x-webhook-timestamp": ts,
      "x-webhook-signature": `sha256=${createHmac("sha256", SECRET).update(`${ts}.${mime}`).digest("hex")}`,
    },
    data: mime,
  });
  expect(delivered.status()).toBe(200);

  let replyId = "";
  await expect
    .poll(async () => {
      const r = await request.get(`${API}/replies?filter=unread`, {
        headers: as("operator-token.txt"),
      });
      const items = ((await r.json()) as { items: { id: string; matched: boolean }[] }).items;
      replyId = items[0]?.id ?? "";
      return items[0]?.matched ?? false;
    })
    .toBe(true);

  expect(
    (
      await post("operator-token.txt", `/replies/${replyId}/analyses`, { category: "interested" })
    ).status(),
  ).toBe(201);
  const draft = await post("operator-token.txt", `/replies/${replyId}/drafts`, {
    statements: [
      { id: "s1", kind: "substantive", text: "Rejection review is where sender onboarding slows." },
      { id: "s2", kind: "cta", text: "Would a working session next month help?" },
    ],
  });
  expect(draft.status()).toBe(201);
  const draftId = ((await draft.json()) as { id: string }).id;
  expect(
    (await post("lead-token.txt", `/reply-drafts/${draftId}/approve`, { versionNo: 1 })).status(),
  ).toBe(200);
  const refused = await post("lead-token.txt", `/reply-drafts/${draftId}/send`);
  expect(refused.status()).toBe(409);
  expect(((await refused.json()) as { codes: string[] }).codes).toEqual([
    "contact_not_contactable",
    "unsubscribed",
  ]);
  const after = await request.get(`${API}/reply-drafts/${draftId}`, {
    headers: as("operator-token.txt"),
  });
  expect(await after.json()).toMatchObject({ state: "approved", sends: [] });
});
