import { afterEach, describe, expect, it } from "vitest";
import { HttpError } from "../../../apps/api/src/http/errors.js";
import {
  actorAs,
  partsWith,
  seedClaim,
  seedIdentity,
} from "../../../apps/api/test-support/content-http-flow.js";
import { offer6Findings } from "../../../apps/api/test-support/workshop-findings.js";
import { FIELD_NAMES } from "../../../apps/api/test-support/workshops-harness.js";
import {
  advance,
  approveNotice,
  count,
  importOrganisations,
  makeContact,
  OFFER_6_KEY,
  ok,
  seedEvidence,
  submitPublic,
  workshopFor,
} from "../support/flows.js";
import { expectFunnel, expectRecommendationsTrace } from "../support/cross-feature.js";
import { expectNothingSent } from "../support/setup.js";
import { owned } from "../support/owner.js";
import { freshStack, type AcceptanceStack } from "../support/stack.js";
import { step } from "../support/steps.js";

// Scenario B (riverbend-health, ICP 2, Offer 6): from the buyer's statement to a person's decision, in one
// stack. Observed, inferred and buyer-confirmed stay apart; unknown stays unknown; field names carry no values.
const OWNER = "008 FR-012";
let stack: AcceptanceStack;
afterEach(async () => {
  await stack.close();
});

describe(owned(OWNER, "Scenario B: ICP 2, Offer 6 (riverbend-health)"), () => {
  it("B.01 to B.17: buyer statement, field names only, a bounded go/no-go with unknowns, a person's decision", async () => {
    stack = await freshStack({ researchScenario: "riverbend" });
    const { fx } = stack;
    const as = stack.as;
    let accountId = "";
    let buyerSignalId = "";
    let hypothesisId = "";

    await step(
      "B.01",
      "002 FR-001",
      "riverbend-health is imported and resolves by its domain",
      async () => {
        await importOrganisations(stack);
        accountId = (
          fx.db.raw
            .prepare(
              "SELECT account_id id FROM account_domain WHERE domain = 'riverbend-health.example'",
            )
            .get() as { id: string }
        ).id;
        approveNotice(stack);
        for (const body of [
          {
            kind: "public_org_site",
            matchType: "host_suffix",
            pattern: "riverbend-health.example",
          },
          { kind: "public_regulatory", matchType: "host_suffix", pattern: "evidence.example" },
        ])
          ok(await as("admin")("POST", "/research-sources", body));
      },
    );
    await step(
      "B.02",
      "003 FR-006",
      "the buyer statement 'pilot worked on demo data, failed on ours' is recorded by a person as buyer-confirmed",
      async () => {
        const res = ok(
          await as("analyst")("POST", "/signals", {
            accountId,
            typeKey: "org_profile_fact",
            observation: "Buyer statement: the pilot worked on demo data and failed on ours.",
            observedAt: fx.clock.now.toISOString(),
            source: {
              sourceId: "default-source-buyer_statement",
              ref: "call-note-riverbend-2026-11-10",
            },
            evidenceStatus: "buyer_confirmed",
          }),
          201,
        );
        buyerSignalId = res.json<{ signal: { id: string } }>().signal.id;
      },
    );
    await step(
      "B.03",
      "003 FR-001",
      "research keeps buying authority, budget, architecture, status and source systems as unknown",
      async () => {
        const started = ok(
          await as("analyst")("POST", `/accounts/${accountId}/research`, {
            sources: [{ address: "https://www.riverbend-health.example/news/pilot" }],
          }),
          202,
        );
        await fx.research.runner.execute(started.json<{ id: string }>().id);
        const run = (
          await as("analyst")("GET", `/research-runs/${started.json<{ id: string }>().id}`)
        ).json<{ state: string; summary: { unknowns: { topic: string }[] } }>();
        expect(run.state).toBe("completed");
        const unknowns = run.summary.unknowns.map((u) => u.topic);
        for (const t of [
          "buying_authority",
          "budget",
          "data_architecture",
          "project_status",
          "source_systems",
        ])
          expect(unknowns).toContain(t);
      },
    );
    await step(
      "B.04",
      "004 FR-005",
      "the problem interpretation lists ten discovery questions and what is still unknown",
      async () => {
        const interp = ok(
          await as("analyst")("POST", `/accounts/${accountId}/problem-interpretations`, {
            statement: "Our pilot worked on demo data but failed on ours, and we cannot tell why.",
            sourceSignalId: buyerSignalId,
          }),
          201,
        ).json<{ id: string; discoveryQuestions: unknown[]; unknowns: string[] }>();
        expect(interp.discoveryQuestions).toHaveLength(10);
        expect(interp.unknowns).toEqual([
          "Who owns the data feeding the pilot.",
          "Who holds the budget for the pilot.",
        ]);
        const proposal = (
          await as("analyst")("GET", `/accounts/${accountId}/hypotheses?acceptance=proposed`)
        ).json<{ items: { id: string; category: string }[] }>().items[0]!;
        expect(proposal.category).toBe("pilot_input_quality");
        hypothesisId = proposal.id;
        ok(await as("analyst")("POST", `/hypotheses/${hypothesisId}/accept`));
        ok(
          await as("analyst")("POST", `/hypotheses/${hypothesisId}/evidence`, {
            signalId: buyerSignalId,
            role: "supporting",
          }),
        );
      },
    );
    await step(
      "B.05",
      "004 FR-010",
      "validated is refused while the buyer-confirmed signal waits for review, and allowed once a person approves it",
      async () => {
        const refused = await as("sme")("PATCH", `/hypotheses/${hypothesisId}`, {
          status: "validated",
          note: "The buyer confirmed the failure on real data.",
        });
        expect(refused.status).toBe(422);
        expect(refused.body).toContain("validated_needs_buyer_confirmed_evidence");
        ok(await as("sme")("POST", `/signals/${buyerSignalId}/review`, { decision: "approve" }));
        const validated = ok(
          await as("sme")("PATCH", `/hypotheses/${hypothesisId}`, {
            status: "validated",
            note: "Confirmed on real data and the signal is approved.",
          }),
        );
        expect(
          validated.json<{ status: string; buyerConfirmedFacts: { signalId: string }[] }>(),
        ).toMatchObject({ status: "validated" });
        expect(
          validated
            .json<{ buyerConfirmedFacts: { signalId: string }[] }>()
            .buyerConfirmedFacts.map((f) => f.signalId),
        ).toEqual([buyerSignalId]);
      },
    );
    await step("B.06", "002 FR-040", "the ICP is ICP 2 with a priority fit", () => {
      seedEvidence(stack);
      const fit = fx.db.transaction((tx) =>
        fx.routing.icp.assess(tx, accountId, {
          actorId: "system",
          actorType: "system",
          correlationId: "acceptance",
          now: () => fx.clock.now,
        }),
      );
      expect(fit.icp).toBe("icp2");
      expect(["strong", "possible"]).toContain(fit.fit);
    });
    await step(
      "B.07",
      "006 FR-005",
      "the recommendation is Offer 6 and explains itself",
      async () => {
        const rec = ok(
          await as("operator")("POST", `/accounts/${accountId}/offer-recommendations`, {}),
          201,
        ).json<{ id: string; outcome: string; offerKey: string | null }>();
        expect(rec).toMatchObject({ outcome: "offer", offerKey: OFFER_6_KEY });
        expect(
          JSON.stringify((await as("operator")("GET", `/offer-recommendations/${rec.id}`)).json())
            .length,
        ).toBeGreaterThan(100);
      },
    );
    await step(
      "B.08",
      "009 FR-002",
      "an operator drafts outreach and the campaign approver approves it; approval sends nothing",
      async () => {
        await seedIdentity(fx);
        fx.db.raw.prepare("UPDATE account SET country = 'US' WHERE id = ?").run(accountId);
        const op = fx.content.opportunities.create(actorAs(fx, "gtm_operator"), {
          icpKey: "icp2",
          personaKey: "integration_lead",
          offerId: "offer-6",
          substantivePoint: "A pilot that worked on demo data can fail on real inputs.",
          sources: [{ kind: "hypothesis", refId: hypothesisId, role: "supporting" }],
        });
        const asset = fx.content.assets.create(actorAs(fx, "gtm_operator"), op.id, {
          parts: partsWith(seedClaim(fx)),
        });
        fx.content.assets.review(actorAs(fx, "campaign_approver"), asset.versions[0]!.id, {
          decision: "approved",
        });
        const campaign = fx.campaigns.campaigns.create(actorAs(fx, "gtm_operator"), {
          name: "Offer 6 first wave",
          icpKey: "icp2",
          offerId: "offer-6",
          assetId: asset.id,
          contentVersionNo: 1,
        });
        const contact = makeContact(stack, "casey.datalead@riverbend-health.example", accountId);
        await fx.routing.recommendations.recommend(actorAs(fx, "administrator"), {
          accountId,
          contactId: contact.contactId,
        });
        const view = fx.campaigns.campaigns.addRecipients(
          actorAs(fx, "gtm_operator"),
          campaign.id,
          { lockNo: campaign.lockNo, contacts: [{ contactId: contact.contactId, accountId }] },
        );
        expect(fx.email.requests).toHaveLength(0);
        const submitted = fx.campaigns.campaigns.submit(actorAs(fx, "gtm_operator"), view.id);
        if (submitted.state !== "approved")
          fx.campaigns.campaigns.decide(actorAs(fx, "campaign_approver", "approver-b"), view.id, {
            decision: "approve",
          });
        expect(
          (await as("lead")("GET", `/campaigns/${view.id}`)).json<{ state: string }>().state,
        ).toBe("approved");
        expect(fx.email.requests).toHaveLength(0);
      },
    );
    const intake = {
      useCase: "Readmission risk pilot",
      pilotOwner: "Clinical informatics lead",
      sourceSystems: ["Synthetic clinical system", "Synthetic laboratory system"],
      fieldNames: FIELD_NAMES,
      dataLead: "Integration lead",
      attendees: ["Integration lead", "Pilot owner"],
    };
    await step(
      "B.09",
      "007 FR-011",
      "an intake that carries a value with a field name is refused; field names alone are accepted",
      async () => {
        const withValue = await submitPublic(stack, OFFER_6_KEY, {
          kind: "intake",
          email: "integration.lead@riverbend-health.example",
          role: "Integration Lead",
          orgName: "Riverbend Health",
          orgType: "health_system",
          intake: {
            ...intake,
            fieldNames: [...FIELD_NAMES.slice(0, 9), "mrn: 00123456 for Jordan Testcase"],
          },
        });
        expect(
          withValue.statusCode,
          "an intake carrying values must be refused",
        ).toBeGreaterThanOrEqual(400);
        expect(JSON.stringify(fx.db.raw.prepare("SELECT * FROM offer_request").all())).not.toMatch(
          /Testcase|00123456/,
        );
      },
    );
    let workshop: { id: string; accountId: string } | undefined;
    await step(
      "B.10",
      "007 FR-011",
      "ten field names, the use case and the source-system names are accepted, on the same account",
      async () => {
        workshop = await workshopFor(
          stack,
          OFFER_6_KEY,
          "riverbend-health.example",
          "Riverbend Health",
          intake,
        );
        expect(workshop.accountId).toBe(accountId);
        expect(FIELD_NAMES).toHaveLength(10);
      },
    );
    const move = async (action: string, over: Record<string, unknown> = {}) => {
      const { lockNo } = (await as("operator")("GET", `/workshops/${workshop!.id}`)).json<{
        lockNo: number;
      }>();
      return ok(
        await as("operator")("POST", `/workshops/${workshop!.id}/transition`, {
          action,
          lockNo,
          ...over,
        }),
      );
    };
    await step("B.11", "007 FR-020", "the workshop is booked and held", async () => {
      await move("book", {
        scheduledAt: new Date(fx.clock.now.getTime() + 3 * 86_400_000).toISOString(),
      });
      await move("hold");
    });
    await step(
      "B.12",
      "007 FR-031",
      "ten fields are traced across five dimensions; unknown stays unknown, the view is conditional, a third source is refused",
      async () => {
        const findings = offer6Findings();
        findings.fields[2]!.observations.provenance.status = "unknown";
        findings.overall.dependsOnUnknowns = [{ field: FIELD_NAMES[2]!, dimension: "provenance" }];
        const tooMany = structuredClone(findings);
        tooMany.inputAuditScope.sources = ["Source A", "Source B", "Source C"];
        const refused = await as("operator")("PUT", `/workshops/${workshop!.id}/findings`, {
          content: tooMany,
        });
        expect(
          refused.status,
          "an Input Audit scope has at most two sources",
        ).toBeGreaterThanOrEqual(400);
        ok(
          await as("operator")("PUT", `/workshops/${workshop!.id}/findings`, { content: findings }),
        );
        ok(await as("operator")("POST", `/workshops/${workshop!.id}/findings/finalise`, {}));
        ok(await as("operator")("POST", `/workshops/${workshop!.id}/output`));
        const page = ok(
          await as("lead")("POST", `/workshops/${workshop!.id}/output/approve`),
        ).json<{
          sections: { findings: string; unknowns: string; disclaimer: string; nextStep: string };
        }>();
        expect(page.sections.findings).toContain("Overall view: conditional");
        expect(page.sections.unknowns).toContain(`${FIELD_NAMES[2]} (provenance)`);
        expect(page.sections.unknowns, "unknown is not a negative").not.toMatch(/gap|fail/i);
        expect(page.sections.disclaimer).toContain("not a guarantee");
        expect(page.sections.nextStep).toContain("Input Audit");
        const view = (await as("operator")("GET", `/workshops/${workshop!.id}/findings`)).json<{
          current: { content: { fields: unknown[]; inputAuditScope: { sources: unknown[] } } };
          summary: { unknown: number; notRecorded: number };
        }>();
        expect(view.current.content.fields).toHaveLength(10);
        expect(view.current.content.inputAuditScope.sources.length).toBeLessThanOrEqual(2);
        expect(view.summary).toMatchObject({ unknown: 1, notRecorded: 0 });
      },
    );
    advance(stack, 4 * 86_400_000);
    await step(
      "B.13",
      "007 FR-022",
      "the page is handed over and findings are recorded",
      async () => {
        ok(
          await as("operator")("POST", `/workshops/${workshop!.id}/output/share`, {
            how: "handed_over",
          }),
        );
      },
    );

    const lead = actorAs(fx, "sales_service_lead", "lead-b");
    const q = fx.qualification;
    const today = () => fx.clock.now.toISOString().slice(0, 10);
    let qualificationId = "";
    const detail = () => q.reader.detail(lead, qualificationId);
    const factOf = (dimension: string) =>
      dimension === "budget_owner"
        ? detail().fundingPath.budgetOwner
        : detail().facts.find((f) => f.dimension === dimension)!;
    const buyerNote = () =>
      q.evidence.add(lead, qualificationId, {
        kind: "note",
        note: "The buyer lead said on the call that they decide on this budget",
        source: "call",
        statedByLabel: "Buyer lead",
        buyerSide: true,
        occurredOn: today(),
      });
    const confirmPerson = (dimension: "owner" | "economic_buyer" | "budget_owner") => {
      const f = factOf(dimension);
      return q.facts.confirm(lead, f.id, {
        source: "call",
        occurredOn: today(),
        evidenceIds: [buyerNote().id],
        value: { name: "Robin Example", role: "Data office lead" },
        lockNo: f.lockNo,
      });
    };
    const audit = {
      engagementTypeKey: "input_audit",
      formats: ["HL7 v2"],
      sources: ["Source system A"],
      senders: [] as string[],
      useCase: "Readmission risk pilot",
      environment: "non-production, read-only",
    };
    const refusal = async (fn: () => unknown) => {
      try {
        await fn();
      } catch (error) {
        if (error instanceof HttpError) return { status: error.status, codes: error.codes ?? [] };
        throw error;
      }
      throw new Error("expected a refusal");
    };

    await step(
      "B.14",
      "008 FR-001",
      "a qualification is opened on the same account with pilot owner, economic buyer and budget owner unknown",
      () => {
        qualificationId = q.qualifications.open(lead, { workshopId: workshop!.id }).id;
        expect(detail().evaluation.sqlMet).toBe(false);
        for (const d of ["owner", "economic_buyer", "budget_owner"])
          expect(factOf(d).status).toBe("unknown");
      },
    );
    await step(
      "B.15",
      "008 FR-012",
      "with the pilot owner and buyer confirmed and the budget owner only hypothesised, the rule is not met and scoping is refused",
      async () => {
        confirmPerson("owner");
        confirmPerson("economic_buyer");
        const b = factOf("budget_owner");
        q.facts.record(lead, b.id, {
          status: "hypothesised",
          value: { name: "Robin Example", role: "Data office lead" },
          basis: "Named on a public page",
          evidenceIds: [
            q.evidence.add(lead, qualificationId, {
              kind: "note",
              note: "A published chart lists this person",
              source: "workshop",
              statedByLabel: "Public page",
              buyerSide: false,
              occurredOn: today(),
            }).id,
          ],
          lockNo: b.lockNo,
        });
        expect(detail().evaluation.conditions.map((c) => `${c.key}:${c.met}`)).toEqual([
          "pilot_owner_named_confirmed:true",
          "economic_buyer_named_confirmed:true",
          "budget_owner_named_confirmed:false",
        ]);
        expect(
          (await refusal(() => q.scopeRequests.create(lead, { qualificationId, ...audit }))).codes,
        ).toContain("not_sales_qualified");
      },
    );
    await step(
      "B.16",
      "008 FR-013",
      "a person defers; the Input Audit is not scoped and the outcome is recorded",
      () => {
        q.outcomes.record(lead, qualificationId, {
          outcome: "defer",
          reasonKey: "no_funding_path",
        });
        expect(count(stack, "scope_request")).toBe(0);
      },
    );
    await step(
      "B.17",
      "012 FR-001",
      "the outcome reaches the pipeline: not qualified, and analytics refresh runs",
      async () => {
        fx.pipeline.watcher.run();
        fx.pipeline.ingest.run();
        const list = (await as("executive")("GET", "/opportunities")).json<{
          items: { accountId: string; stage: string }[];
        }>().items;
        const mine = list.find((o) => o.accountId === accountId);
        expect(mine, "an opportunity exists").toBeTruthy();
        expect(["qualified", "scoping"], "Scenario B is not qualified").not.toContain(mine!.stage);
        await expectFunnel(stack, "offer6", {
          "offer6.requested": 1,
          "offer6.booked": 1,
          "offer6.held": 1,
          "offer6.go_no_go": 1,
          "offer6.sql_met": 0,
          "offer6.scoping": 0,
        });
      },
    );
    await step(
      "B.18",
      "014 FR-010",
      "every recommendation traces to its evidence (hypothesis, signal, source, date)",
      () => {
        expectRecommendationsTrace(stack, accountId);
      },
    );
    expectNothingSent(fx);
  });
});
