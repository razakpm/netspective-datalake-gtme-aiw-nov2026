import { describe, expect, it } from "vitest";
import { SesEmail } from "@gtm/providers";
import { approvedCampaign } from "../test-support/campaign-flow.js";

// Feature 009 task T065 / quickstart V42 (spec SC-011): the send, retry, idempotency and unsubscribe-skip
// paths run unchanged against the SES adapter over a recorded fake fetch. No real endpoint is called and
// no content, campaign or approval code differs from the fake-provider runs.
type Mode =
  { kind: "ok" } | { kind: "status"; status: number; type?: string } | { kind: "timeout" };
function recordedSes() {
  const calls: { url: string; body: Record<string, unknown> | null }[] = [];
  const script: Mode[] = [];
  let seq = 0;
  const fetch = (async (url: string, init: RequestInit) => {
    const body = init.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null;
    calls.push({ url, body });
    if (url.includes("/v2/email/identities/")) {
      return new Response(
        JSON.stringify({ VerifiedForSendingStatus: true, DkimAttributes: { Status: "SUCCESS" } }),
        { status: 200 },
      );
    }
    const mode = script.shift() ?? { kind: "ok" };
    if (mode.kind === "timeout") throw Object.assign(new Error("aborted"), { name: "AbortError" });
    if (mode.kind === "status")
      return new Response(JSON.stringify({ __type: mode.type ?? "" }), { status: mode.status });
    return new Response(JSON.stringify({ MessageId: `ses-${++seq}` }), { status: 200 });
  }) as unknown as typeof globalThis.fetch;
  const provider = new SesEmail({
    region: "us-east-1",
    accessKeyId: "AKIDEXAMPLE0000000000",
    secretAccessKey: "s".repeat(40),
    fetch,
    now: () => new Date("2026-12-03T10:00:00.000Z"),
  });
  const sends = () => calls.filter((c) => c.url.endsWith("/v2/email/outbound-emails"));
  return { provider, calls, script, sends };
}

describe("sending through the SES adapter (recorded requests)", () => {
  it("sends each message once with both bodies and the unsubscribe headers, even when the job runs twice", async () => {
    const ses = recordedSes();
    const { h, c } = await approvedCampaign({ emailProvider: ses.provider });
    h.send.queue(h.lead(), c.id);
    const m = h.messages.list(h.reader(), c.id)[0]!;
    await Promise.all([h.send.send(m.id), h.send.send(m.id)]);
    await h.runSends();
    expect(ses.sends()).toHaveLength(2);
    const body = ses.sends()[0]!.body as {
      Content: { Simple: { Headers: { Name: string }[]; Body: { Text: unknown; Html: unknown } } };
    };
    expect(body.Content.Simple.Headers.map((x) => x.Name)).toEqual([
      "List-Unsubscribe",
      "List-Unsubscribe-Post",
    ]);
    expect(body.Content.Simple.Body.Text).toBeTruthy();
    expect(
      h.messages
        .list(h.reader(), c.id)
        .map((x) => [x.state, x.providerMessageId?.startsWith("ses-")]),
    ).toEqual([
      ["sent", true],
      ["sent", true],
    ]);
    expect(h.outboxOf("message.sent")[0]).toMatchObject({ provider: "ses" });
  });

  it("retries throttling, never retries a timeout, and fails a rejection", async () => {
    const ses = recordedSes();
    const { h, c } = await approvedCampaign({ emailProvider: ses.provider });
    ses.script.push(
      { kind: "status", status: 429, type: "TooManyRequestsException" },
      { kind: "timeout" },
    );
    h.send.queue(h.lead(), c.id);
    await h.runSends();
    const states = () =>
      h.messages
        .list(h.reader(), c.id)
        .map((x) => x.state)
        .sort();
    expect(states()).toEqual(["queued", "unconfirmed"]);
    ses.script.push({ kind: "status", status: 400, type: "MessageRejected" });
    h.advance(3_700_000);
    await h.runSends();
    expect(states()).toEqual(["failed", "unconfirmed"]);
    expect(ses.sends()).toHaveLength(3);
  });

  it("skips a recipient who unsubscribed after queueing; SES is never called for them", async () => {
    const ses = recordedSes();
    const { h, c } = await approvedCampaign({ emailProvider: ses.provider });
    h.send.queue(h.lead(), c.id);
    h.consent.set(Object.values(h.contactIds)[0]!.id, "not_given");
    h.consent.set(Object.values(h.contactIds)[1]!.id, "not_given");
    await h.runSends();
    expect(ses.sends()).toHaveLength(0);
    expect(h.messages.list(h.reader(), c.id).map((x) => x.skipCode)).toEqual([
      "permission_refused",
      "permission_refused",
    ]);
  });
});
