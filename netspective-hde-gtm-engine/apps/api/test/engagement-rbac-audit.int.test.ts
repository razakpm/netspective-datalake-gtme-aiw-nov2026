import { FOUNDATION_ROLE_PERMISSIONS, ROLE_KEYS, type Permission } from "@gtm/domain";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { HttpError } from "../src/http/errors.js";
import { CatalogueRefusal, type CatalogueActor } from "../src/platform/catalogue.js";
import { actorAs } from "../test-support/content-http-flow.js";
import { buildIdentityFixture, type IdentityFixture } from "../test-support/identity-fixture.js";

// Feature 010 task T059 (quickstart V37): every engagement and reply operation against every role. A role that
// lacks the right is refused with 403 and one audited refusal, before anything is looked up; a holder gets past
// the check (here to a 404 on a missing record). AI and system actors can never approve, send, confirm or
// suppress. Refusals carry identifiers only.
let fx: IdentityFixture;
beforeEach(async () => {
  fx = await buildIdentityFixture();
});
afterEach(async () => {
  await fx.app.close();
});

type Op = [name: string, permission: Permission, run: (a: CatalogueActor) => unknown];
const ops = (): Op[] => [
  ["list replies", "replies.read", (a) => fx.replies.replies.list(a, {})],
  ["read a reply", "replies.read", (a) => fx.replies.replies.get(a, "nope")],
  ["mark read", "replies.triage", (a) => fx.replies.replies.markRead(a, "nope")],
  ["link", "replies.triage", (a) => fx.replies.replies.link(a, "nope", { messageId: "m" })],
  [
    "classify",
    "replies.triage",
    (a) => fx.replies.replies.classify(a, "nope", { category: "other" }),
  ],
  [
    "opt-out review",
    "replies.triage",
    (a) => fx.replies.replies.decideOptOut(a, "nope", { decision: "confirm" }),
  ],
  [
    "confirm statement",
    "buyer_statements.confirm",
    (a) => fx.replies.extracts.decide(a, "nope", { decision: "confirm" }),
  ],
  ["create draft", "replies.triage", (a) => fx.replies.drafts.create(a, "nope", {})],
  [
    "save draft",
    "replies.triage",
    (a) =>
      fx.replies.drafts.save(a, "nope", {
        statements: [{ id: "s1", kind: "substantive", text: "x" }],
        lockNo: 1,
      }),
  ],
  [
    "approve draft",
    "replies.approve",
    (a) => fx.replies.drafts.approve(a, "nope", { versionNo: 1 }),
  ],
  ["send draft", "replies.approve", (a) => fx.replies.drafts.send(a, "nope")],
  ["cancel draft", "replies.triage", (a) => fx.replies.drafts.cancel(a, "nope")],
  ["read draft", "replies.read", (a) => fx.replies.drafts.get(a, "nope")],
  ["account history", "engagement.read", (a) => fx.replies.history.ofAccount(a, "nope", {})],
  [
    "update source",
    "webhooks.manage",
    (a) => fx.replies.sources.update(a, "nope", { enabled: false }),
  ],
  [
    "decide subscription",
    "webhooks.manage",
    (a) => fx.replies.sources.decideSubscription(a, "nope", { decision: "refuse" }),
  ],
  ["list sources", "webhooks.read", (a) => fx.replies.sources.list(a)],
];
const outcome = async (fn: () => unknown): Promise<number> => {
  try {
    await fn();
    return 200;
  } catch (e) {
    if (e instanceof HttpError || e instanceof CatalogueRefusal) return e.status;
    throw e;
  }
};
const denied = () =>
  (
    fx.db.raw.prepare("SELECT count(*) n FROM audit_event WHERE outcome = 'denied'").get() as {
      n: number;
    }
  ).n;

describe("engagement and reply permissions", () => {
  it("V37: refuses every role lacking the right with one audited refusal, and lets holders through", async () => {
    for (const role of ROLE_KEYS) {
      const held = new Set<string>(FOUNDATION_ROLE_PERMISSIONS[role]);
      for (const [name, permission, run] of ops()) {
        const before = denied();
        const status = await outcome(() => run(actorAs(fx, role)));
        if (held.has(permission)) {
          expect(status, `${role} ${name}`).not.toBe(403);
        } else {
          expect(status, `${role} ${name}`).toBe(403);
          expect(denied() - before, `${role} ${name}`).toBe(1);
        }
      }
    }
  });

  it("never lets an AI or system actor approve, send, confirm, triage or suppress", async () => {
    for (const actorType of ["ai", "system"] as const) {
      const a = { ...actorAs(fx, "administrator"), actorType };
      for (const [name, permission, run] of ops()) {
        if (permission.endsWith(".read") || permission === "webhooks.manage") continue;
        expect(await outcome(() => run(a)), `${actorType} ${name}`).toBe(403);
      }
    }
  });

  it("records refusals with identifiers and codes only", async () => {
    await outcome(() =>
      fx.replies.extracts.decide(actorAs(fx, "read_only_executive"), "ex-1", {
        decision: "confirm",
        text: "Sam Pilot leads it",
      }),
    );
    const row = fx.db.raw
      .prepare("SELECT * FROM audit_event WHERE outcome = 'denied' ORDER BY rowid DESC LIMIT 1")
      .get() as Record<string, unknown>;
    expect(row["entity_id"]).toBe("ex-1");
    expect(JSON.stringify(row)).not.toContain("Sam Pilot");
  });
});
