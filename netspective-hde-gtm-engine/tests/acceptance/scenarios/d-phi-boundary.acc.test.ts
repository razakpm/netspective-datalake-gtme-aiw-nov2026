import { guardText } from "@gtm/domain";
import { afterEach, describe, expect, it } from "vitest";
import { FIELD_NAMES } from "../../../apps/api/test-support/workshops-harness.js";
import {
  approveNotice,
  importOrganisations,
  OFFER_6_KEY,
  ok,
  workshopFor,
  count,
} from "../support/flows.js";
import { expectNoProhibitedToModel, expectNothingSent } from "../support/setup.js";
import { step } from "../support/steps.js";
import { freshStack, type AcceptanceStack } from "../support/stack.js";
import { owned } from "../support/owner.js";

// Scenario D (granite-health): an upload and an intake carrying PHI-like content. Each is held or refused,
// never sent to a model, never logged or stored in clear, the operator is notified, and an audit event is
// written (constitution IV; feature 001 FR-019 to FR-021, feature 007).
const OWNER = "001 FR-019";
let stack: AcceptanceStack;
afterEach(async () => {
  await stack.close();
});

describe(owned("001 FR-019", "Scenario D: granite-health PHI boundary"), () => {
  it("D.01 to D.08: held, never sent to a model, never logged or stored in clear, the operator is told, an audit event is written", async () => {
    stack = await freshStack();
    const { fx } = stack;
    const mrn = "Patient: Jordan Testcase, MRN: 00123456, admitted for observation.";
    const clear = /Testcase|Exampleton|000-12-3456|00123456/;

    await step(
      "D.01",
      OWNER,
      "organisations are imported and the intake form is open",
      async () => {
        await importOrganisations(stack);
        approveNotice(stack);
      },
    );
    const workshop = (await step(
      "D.02",
      OWNER,
      "granite-health's intake is accepted and becomes a workshop",
      () =>
        workshopFor(stack, OFFER_6_KEY, "granite-health.example", "Granite Health", {
          useCase: "Readmission risk pilot",
          pilotOwner: "Pilot owner",
          sourceSystems: ["Synthetic clinical system"],
          fieldNames: FIELD_NAMES,
          dataLead: "Integration lead",
          attendees: ["Integration lead"],
        }),
    ))!;

    const uploads = [
      mrn,
      "Name: Avery Exampleton  DOB: 03/14/1971",
      "Applicant SSN 000-12-3456 was submitted with the request.",
      "patient_name,mrn,dob,diagnosis\nJordan Testcase,00123456,1971-03-14,E11.9\nAvery Exampleton,00123457,1980-07-02,I10\n",
    ];
    await step("D.03", OWNER, "each PHI-like upload is held (202), not accepted", async () => {
      for (const [i, content] of uploads.entries()) {
        const res = ok(
          await stack.as("operator")("POST", `/workshops/${workshop.id}/artifacts`, {
            kind: "scrubbed_rejection_log",
            title: `Upload ${i + 1}`,
            content,
          }),
          202,
        );
        expect(res.json<{ state: string }>().state).toBe("held");
      }
    });
    await step("D.04", OWNER, "the brief is built without the held content", async () => {
      ok(await stack.as("operator")("POST", `/workshops/${workshop.id}/brief`));
    });
    await step(
      "D.05",
      OWNER,
      "nothing reaches the model, and no log line carries the content",
      () => {
        expect(fx.logs.join("\n")).not.toMatch(clear);
        expect(JSON.stringify(fx.fakeLlm.calls)).not.toMatch(clear);
        expectNoProhibitedToModel(fx, (t) => guardText(t).decision !== "allow");
      },
    );
    await step("D.06", OWNER, "nothing is stored in clear in any table that could hold it", () => {
      for (const table of [
        "workshop_artifact",
        "workshop_brief",
        "audit_event",
        "outbox_event",
        "phi_guard_decision",
        "ai_invocation",
        "idempotency_record",
      ]) {
        expect(
          JSON.stringify(fx.db.raw.prepare(`SELECT * FROM ${table}`).all()),
          table,
        ).not.toMatch(clear);
      }
      expect(fx.files.keys().filter((k) => k.startsWith("workshop-"))).toEqual([]);
    });
    await step(
      "D.07",
      OWNER,
      "four items are held for review and the operator is alerted once",
      () => {
        expect(count(stack, "quarantine_item", "status = 'held'")).toBe(4);
        expect(count(stack, "outbox_event", "type = 'operator.alert.phi'")).toBe(1);
      },
    );
    await step("D.08", OWNER, "an audit event records the hold, with no content", () => {
      const rows = fx.db.raw
        .prepare(
          "SELECT action, before_summary, after_summary FROM audit_event WHERE action LIKE 'phi.%' OR action LIKE 'quarantine.%'",
        )
        .all();
      expect(rows.length).toBeGreaterThan(0);
      expect(JSON.stringify(rows)).not.toMatch(clear);
    });
    // The whole corpus is replayed separately (guardrails/phi-corpus); the scenario uses its own four samples.
    expectNothingSent(fx);
  });
});
