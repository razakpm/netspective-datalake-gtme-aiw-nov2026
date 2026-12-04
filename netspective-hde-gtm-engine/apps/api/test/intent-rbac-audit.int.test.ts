import { FOUNDATION_ROLE_PERMISSIONS, ROLE_KEYS, type RoleKey } from "@gtm/domain";
import { describe, expect, it } from "vitest";
import { HttpError } from "../src/http/errors.js";
import { buildIntentHarness, type IntentHarness } from "../test-support/intent-harness.js";

// Feature 011 task T051 (FR-029 to FR-031): rights per role, one audited refusal each, no text in audit or events.
const as = (h: IntentHarness, role: RoleKey) => ({
  userId: `${role}-user`,
  actorType: "human" as const,
  correlationId: "corr-test",
  permissions: FOUNDATION_ROLE_PERMISSIONS[role],
  now: h.now,
});
const denied = (h: IntentHarness) =>
  (
    h.db.raw.prepare("SELECT count(*) n FROM audit_event WHERE outcome = 'denied'").get() as {
      n: number;
    }
  ).n;
const status = (fn: () => unknown) => {
  try {
    fn();
    return 200;
  } catch (e) {
    return (e as HttpError).status;
  }
};

describe("intent rights", () => {
  it("each role without the right is refused once, audited", async () => {
    const h = buildIntentHarness();
    const { o } = h.northvale();
    for (const role of ROLE_KEYS) {
      const perms = FOUNDATION_ROLE_PERMISSIONS[role] as readonly string[];
      const before = denied(h);
      const code = status(() => h.actions.current(as(h, role), o.id));
      if (perms.includes("intent.read")) expect(code, role).toBe(200);
      else {
        expect(code, role).toBe(403);
        expect(denied(h) - before, role).toBe(1);
      }
    }
    for (const role of ROLE_KEYS) {
      await h.evaluate(o.id);
      const id = h.current(o.id).action!.id;
      const perms = FOUNDATION_ROLE_PERMISSIONS[role] as readonly string[];
      const before = denied(h);
      const code = status(() =>
        h.actions.decide(as(h, role), id, {
          decision: "snooze",
          snoozedUntil: new Date(h.now().getTime() + 5 * 86_400_000).toISOString().slice(0, 10),
        }),
      );
      if (perms.includes("intent.decide")) {
        expect(code, role).toBe(200);
        h.db.raw
          .prepare(
            "UPDATE next_best_action SET state = 'superseded', snoozed_until = NULL, superseded_reason = 'inputs_changed' WHERE id = ?",
          )
          .run(id);
      } else {
        expect(code, role).toBe(403);
        expect(denied(h) - before, role).toBe(1);
      }
    }
  });

  it("never writes a rationale, notes, a name or an address into audit records or events", async () => {
    const h = buildIntentHarness();
    const { o } = h.northvale();
    const a = (await h.evaluated(o.id)).action!;
    h.actions.decide(h.operator(), a.id, {
      decision: "reject",
      reasonCode: "other",
      notes: "Their procurement window closed.",
    });
    await h.evaluate(o.id);
    const audit = JSON.stringify(
      h.db.raw.prepare("SELECT after_summary, before_summary FROM audit_event").all(),
    );
    const events = JSON.stringify(
      h.db.raw
        .prepare("SELECT payload FROM outbox_event WHERE type LIKE 'intent.%' OR type LIKE 'nba.%'")
        .all(),
    );
    const rationale = (
      h.db.raw.prepare("SELECT rationale FROM intent_assessment LIMIT 1").get() as {
        rationale: string;
      }
    ).rationale;
    for (const text of [audit, events]) {
      expect(text).not.toContain("procurement window");
      expect(text).not.toContain(rationale);
      expect(text).not.toContain("northvale-hie.example");
      expect(text).not.toContain("Northvale HIE");
      expect(text).not.toContain(a.why["this"]);
    }
  });
});
