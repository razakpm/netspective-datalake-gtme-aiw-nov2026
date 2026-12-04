import { describe, expect, it } from "vitest";
import { applyOptOut, checkSuppression } from "../src/modules/contacts/index.js";
import { buildOffersHarness } from "../test-support/offers-harness.js";

// Feature 009 task T016 (research R-12, R-16): an opt-out writes one email_optout row and one suppression on
// the email hash in the caller's transaction, covers every contact with that hash, is safe to repeat, writes
// contact.unsubscribed and is audited as a system action. Routing then excludes the contact.

const count = (h: ReturnType<typeof buildOffersHarness>, sql: string, ...args: string[]) =>
  (h.db.raw.prepare(sql).get(...args) as { n: number }).n;

describe("applyOptOut", () => {
  it("records the opt-out and the suppression once, and routing excludes the contact", async () => {
    const h = buildOffersHarness();
    const o = h.org("northvale", [["sender_onboarding_friction", "observed"]]);
    h.hypothesis(o.id, "onboarding_friction");
    const c = h.contact(o.id, "pat.unsubscribed@northvale-hie.example", { consent: "given" });
    const r = h.db.transaction((tx) =>
      applyOptOut(
        tx,
        { contactId: c.id, emailHash: c.emailHash, kind: "unsubscribe", source: "link" },
        h.now,
      ),
    );
    expect(r.applied).toBe(true);
    expect(count(h, "SELECT count(*) n FROM email_optout WHERE contact_id = ?", c.id)).toBe(1);
    expect(
      count(h, "SELECT count(*) n FROM suppression_record WHERE email_hash = ?", c.emailHash),
    ).toBe(1);
    expect(
      h.db.transaction((tx) => checkSuppression(tx, { contactId: c.id, emailHash: c.emailHash }))
        .suppressed,
    ).toBe(true);

    const events = h.db.raw
      .prepare("SELECT payload FROM outbox_event WHERE type = 'contact.unsubscribed'")
      .all() as { payload: string }[];
    expect(events.map((e) => JSON.parse(e.payload))).toEqual([
      { contact_id: c.id, kind: "unsubscribe" },
    ]);
    const audit = h.db.raw
      .prepare(
        "SELECT actor_type, actor_id, after_summary FROM audit_event WHERE action = 'contact.opt_out'",
      )
      .all() as { actor_type: string; actor_id: string | null; after_summary: string }[];
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ actor_type: "system", actor_id: null });
    expect(audit[0]!.after_summary).not.toContain("@");

    const again = h.db.transaction((tx) =>
      applyOptOut(
        tx,
        { contactId: c.id, emailHash: c.emailHash, kind: "unsubscribe", source: "one_click" },
        h.now,
      ),
    );
    expect(again.applied).toBe(false);
    expect(count(h, "SELECT count(*) n FROM email_optout")).toBe(1);
    expect(count(h, "SELECT count(*) n FROM suppression_record")).toBe(1);

    const rec = await h.recommendations.recommend(h.actor("operator"), {
      accountId: o.id,
      contactId: c.id,
    });
    expect(rec).toMatchObject({ outreach: "blocked", blockedReasons: ["contact_suppressed"] });
  });

  it("covers every contact with the same email hash, at any account", () => {
    const h = buildOffersHarness();
    const a = h.org("northvale");
    const b = h.org("riverbend");
    const first = h.contact(a.id, "shared.person@example.org");
    const second = h.contact(b.id, "shared.person@example.org");
    expect(first.emailHash).toBe(second.emailHash);
    h.db.transaction((tx) =>
      applyOptOut(
        tx,
        {
          contactId: first.id,
          emailHash: first.emailHash,
          kind: "complaint",
          source: "provider_event",
        },
        h.now,
      ),
    );
    expect(
      h.db.transaction((tx) =>
        checkSuppression(tx, { contactId: second.id, emailHash: second.emailHash }),
      ).suppressed,
    ).toBe(true);
  });

  it("rolls back with the caller's transaction", () => {
    const h = buildOffersHarness();
    const a = h.org("northvale");
    const c = h.contact(a.id, "rollback.person@northvale-hie.example");
    expect(() =>
      h.db.transaction((tx) => {
        applyOptOut(
          tx,
          {
            contactId: c.id,
            emailHash: c.emailHash,
            kind: "hard_bounce",
            source: "provider_event",
          },
          h.now,
        );
        throw new Error("caller failed");
      }),
    ).toThrow("caller failed");
    expect(count(h, "SELECT count(*) n FROM email_optout")).toBe(0);
    expect(count(h, "SELECT count(*) n FROM suppression_record")).toBe(0);
  });
  it("accepts a reply as the source and announces message.unsubscribed by source (feature 010 task T014)", () => {
    const h = buildOffersHarness();
    const a = h.org("northvale");
    const one = h.contact(a.id, "reply.person@northvale-hie.example");
    const two = h.contact(a.id, "provider.person@northvale-hie.example");
    const three = h.contact(a.id, "confirmed.person@northvale-hie.example");
    const four = h.contact(a.id, "link.person@northvale-hie.example");
    h.db.transaction((tx) => {
      applyOptOut(
        tx,
        { contactId: one.id, emailHash: one.emailHash, kind: "unsubscribe", source: "reply" },
        h.now,
      );
      applyOptOut(
        tx,
        {
          contactId: two.id,
          emailHash: two.emailHash,
          kind: "complaint",
          source: "provider_event",
        },
        h.now,
      );
      applyOptOut(
        tx,
        {
          contactId: three.id,
          emailHash: three.emailHash,
          kind: "unsubscribe",
          source: "reply",
          confirmedByOperator: true,
        },
        h.now,
      );
      applyOptOut(
        tx,
        { contactId: four.id, emailHash: four.emailHash, kind: "unsubscribe", source: "link" },
        h.now,
      );
    });
    const events = (
      h.db.raw
        .prepare(
          "SELECT payload FROM outbox_event WHERE type = 'message.unsubscribed' ORDER BY rowid",
        )
        .all() as { payload: string }[]
    ).map((e) => JSON.parse(e.payload));
    expect(events).toEqual([
      { contact_id: one.id, source: "reply_rule" },
      { contact_id: two.id, source: "provider" },
      { contact_id: three.id, source: "reply_confirmed" },
    ]);
    expect(count(h, "SELECT count(*) n FROM email_optout WHERE source = 'reply'")).toBe(2);
  });
});
