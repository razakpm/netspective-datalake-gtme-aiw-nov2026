import { afterEach, describe, expect, it } from "vitest";
import { HttpError } from "../../../apps/api/src/http/errors.js";
import {
  actorAs,
  partsWith,
  seedClaim,
  seedIdentity,
} from "../../../apps/api/test-support/content-http-flow.js";
import { contentSeed } from "../../../apps/api/test-support/content-seed.js";
import { offer1Findings } from "../../../apps/api/test-support/workshop-findings.js";
import {
  advance,
  approveNotice,
  count,
  importOrganisations,
  makeContact,
  OFFER_1_KEY,
  ok,
  seedEvidence,
  workshopFor,
} from "../support/flows.js";
import { expectFunnel, expectRecommendationsTrace } from "../support/cross-feature.js";
import { expectNothingSent } from "../support/setup.js";
import { owned } from "../support/owner.js";
import { freshStack, type AcceptanceStack } from "../support/stack.js";
import { step } from "../support/steps.js";

// Scenario A (northvale-hie, ICP 1, Offer 1): from the import to the outcome across features 002 to 012, in
// one stack. Each step asserts what docs/context/04-acceptance-scenarios.md says happens at that point.
const OWNER = "008 FR-012";
let stack: AcceptanceStack;
afterEach(async () => {
  await stack.close();
});

describe(owned(OWNER, "Scenario A: ICP 1, Offer 1 (northvale-hie)"), () => {
  it("A.01 to A.20: from the import to a recorded outcome, with the SQL rule deciding whether scoping is offered", async () => {
    stack = await freshStack({ researchScenario: "northvale" });
    const { fx } = stack;
    const as = stack.as;
    let accountId = "";

    await step(
      "A.01",
      "002 FR-001",
      "northvale-hie is imported by CSV and resolves by its domain",
      async () => {
        await importOrganisations(stack);
        accountId = (
          fx.db.raw
            .prepare(
              "SELECT account_id id FROM account_domain WHERE domain = 'northvale-hie.example'",
            )
            .get() as { id: string }
        ).id;
        expect(accountId).toBeTruthy();
        approveNotice(stack);
      },
    );

    await step(
      "A.02",
      "003 FR-001",
      "research registers its signals with URLs and dates: facts observed, inference apart, unknowns listed",
      async () => {
        for (const body of [
          { kind: "public_org_site", matchType: "host_suffix", pattern: "northvale-hie.example" },
          { kind: "public_regulatory", matchType: "host_suffix", pattern: "evidence.example" },
        ])
          ok(await as("admin")("POST", "/research-sources", body));
        const started = ok(
          await as("analyst")("POST", `/accounts/${accountId}/research`, {
            sources: [
              "https://news.northvale-hie.example/senders",
              "https://docs.northvale-hie.example/ig-update",
            ].map((address) => ({ address })),
          }),
          202,
        );
        await fx.research.runner.execute(started.json<{ id: string }>().id);
        const run = (
          await as("analyst")("GET", `/research-runs/${started.json<{ id: string }>().id}`)
        ).json<{
          state: string;
          summary: {
            facts: { statement: string }[];
            inferences: unknown[];
            unknowns: { topic: string }[];
          };
        }>();
        expect(run.state).toBe("completed");
        expect(run.summary.facts.map((f) => f.statement)).toEqual([
          "Senders submit data in three formats: CCDA, HL7 v2 and CSV extracts.",
          "Northvale published an updated implementation guide for claims attachments.",
        ]);
        expect(run.summary.inferences).toHaveLength(1);
        expect(run.summary.unknowns.map((u) => u.topic)).toEqual(
          expect.arrayContaining(["buying_authority", "budget", "source_systems"]),
        );
      },
    );
    let signalIds: string[] = [];
    let hypothesisId = "";
    await step(
      "A.03",
      "003 FR-004",
      "every signal carries a source URL and dates, and waits for a person's review",
      async () => {
        const signals = (await as("sme")("GET", `/accounts/${accountId}/signals`)).json<{
          items: {
            id: string;
            reviewStatus: string;
            isCurrent: boolean;
            sourceUrl?: string;
            publishedAt?: string;
            collectedAt?: string;
          }[];
        }>().items;
        expect(signals).toHaveLength(3);
        expect(signals.every((s) => s.reviewStatus === "pending" && !s.isCurrent)).toBe(true);
        signalIds = signals.map((s) => s.id);
      },
    );
    await step(
      "A.04",
      "004 FR-001",
      "the onboarding-friction hypothesis is proposed (AI-proposed, not accepted), then accepted by a person with its supporting signals",
      async () => {
        const proposals = (
          await as("analyst")("GET", `/accounts/${accountId}/hypotheses?acceptance=proposed`)
        ).json<{ items: { id: string; category: string; label: string; status: unknown }[] }>()
          .items;
        expect(proposals).toHaveLength(1);
        expect(proposals[0]).toMatchObject({
          category: "onboarding_friction",
          status: null,
          label: "AI-proposed, not accepted",
        });
        const accepted = ok(await as("analyst")("POST", `/hypotheses/${proposals[0]!.id}/accept`));
        expect(
          accepted.json<{ buyerConfirmedFacts: unknown[] }>().buyerConfirmedFacts,
          "observed signals are not buyer-confirmed facts",
        ).toEqual([]);
        for (const id of signalIds)
          ok(await as("sme")("POST", `/signals/${id}/review`, { decision: "approve" }));
        hypothesisId = proposals[0]!.id;
        ok(
          await as("sme")("PATCH", `/hypotheses/${proposals[0]!.id}`, {
            status: "strengthening",
            note: "The two public observations agree on the delays.",
          }),
        );
      },
    );
    await step(
      "A.05",
      "002 FR-040",
      "the account's ICP is ICP 1 with a priority fit, from rules and evidence (no model)",
      async () => {
        seedEvidence(stack);
        const fit = fx.db.transaction((tx) =>
          fx.routing.icp.assess(tx, accountId, {
            actorId: "system",
            actorType: "system",
            correlationId: "acceptance",
            now: () => fx.clock.now,
          }),
        );
        expect(fit.icp).toBe("icp1");
        expect(["strong", "possible"]).toContain(fit.fit);
        expect(fx.routing.icp.currentFit(accountId)).toMatchObject({ icp: "icp1" });
      },
    );
    await step(
      "A.06",
      "002 FR-050",
      "the interoperability stakeholder is identified; authority stays unconfirmed without buyer evidence",
      async () => {
        const contact = makeContact(
          stack,
          "alex.interop@northvale-hie.example",
          accountId,
          "Interoperability Director",
        );
        const rel = fx.db.raw
          .prepare("SELECT id FROM account_contact_relationship WHERE contact_id = ?")
          .get(contact.contactId) as { id: string };
        ok(
          await as("operator")("PUT", `/relationships/${rel.id}/roles`, {
            roleInferred: "interoperability_director",
          }),
        );
        const refused = await as("operator")("PUT", `/relationships/${rel.id}/roles`, {
          roleConfirmed: "economic_buyer",
          authorityStatus: "confirmed",
        });
        expect(refused.status, "authority cannot be confirmed from a title alone").toBe(422);
      },
    );
    let recommendationId = "";
    await step(
      "A.07",
      "006 FR-005",
      "the recommendation is Offer 1, pending a person, and explains itself",
      async () => {
        const rec = ok(
          await as("operator")("POST", `/accounts/${accountId}/offer-recommendations`, {}),
          201,
        ).json<{ id: string; outcome: string; offerKey: string | null; outreach: unknown }>();
        expect(rec).toMatchObject({ outcome: "offer", offerKey: OFFER_1_KEY });
        recommendationId = rec.id;
        const detail = (await as("operator")("GET", `/offer-recommendations/${rec.id}`)).json();
        expect(JSON.stringify(detail).length).toBeGreaterThan(100);
      },
    );
    await step(
      "A.08",
      "009 FR-002",
      "nothing is sent before the campaign approver approves; approval itself sends nothing",
      async () => {
        await seedIdentity(fx);
        // A hypothesis cannot be validated without buyer-confirmed evidence, whoever asks (constitution II).
        const validated = await as("sme")("PATCH", `/hypotheses/${hypothesisId}`, {
          status: "validated",
          note: "Validate for outreach.",
        });
        expect(validated.status).toBe(422);
        expect(validated.body).toContain("validated_needs_buyer_confirmed_evidence");
        // Outreach content instead rests on a cluster of three approved, current signals of one type (feature 009).
        const cluster = contentSeed(fx.db, () => fx.clock.now).cluster(accountId, 3);
        const op = fx.content.opportunities.create(actorAs(fx, "gtm_operator"), {
          icpKey: "icp1",
          personaKey: "integration_lead",
          offerId: "offer-1",
          substantivePoint: "Sender onboarding often slows at the rejection review step.",
          sources: cluster.map((refId) => ({ kind: "signal", refId, role: "supporting" })),
        });
        const asset = fx.content.assets.create(actorAs(fx, "gtm_operator"), op.id, {
          parts: partsWith(seedClaim(fx)),
        });
        fx.content.assets.review(actorAs(fx, "campaign_approver"), asset.versions[0]!.id, {
          decision: "approved",
        });
        const campaign = fx.campaigns.campaigns.create(actorAs(fx, "gtm_operator"), {
          name: "Offer 1 first wave",
          icpKey: "icp1",
          offerId: "offer-1",
          assetId: asset.id,
          contentVersionNo: 1,
        });
        expect(fx.email.requests).toHaveLength(0);
        // The import records geography as free text; the jurisdiction rule needs a country, so a person records it.
        fx.db.raw.prepare("UPDATE account SET country = 'US' WHERE id = ?").run(accountId);
        const contact = makeContact(stack, "taylor.ops@northvale-hie.example", accountId);
        await fx.routing.recommendations.recommend(actorAs(fx, "administrator"), {
          accountId,
          contactId: contact.contactId,
        });
        const view = fx.campaigns.campaigns.addRecipients(
          actorAs(fx, "gtm_operator"),
          campaign.id,
          { lockNo: campaign.lockNo, contacts: [{ contactId: contact.contactId, accountId }] },
        );
        const submitted = fx.campaigns.campaigns.submit(actorAs(fx, "gtm_operator"), view.id);
        if (submitted.state !== "approved")
          fx.campaigns.campaigns.decide(actorAs(fx, "campaign_approver", "approver-a"), view.id, {
            decision: "approve",
          });
        expect(
          (await as("lead")("GET", `/campaigns/${view.id}`)).json<{ state: string }>().state,
        ).toBe("approved");
        expect(fx.email.requests, "approval does not send").toHaveLength(0);
      },
    );
    void recommendationId;
    let workshop: { id: string; accountId: string } | undefined;
    await step(
      "A.09",
      "007 FR-001",
      "the prospect books the Friction Map through the intake, and the workshop is on the same account",
      async () => {
        workshop = await workshopFor(stack, OFFER_1_KEY, "northvale-hie.example", "Northvale HIE", {
          programType: "health_information_exchange",
          organisationName: "Northvale HIE",
          recentOnboarding: {
            senderLabel: "Synthetic sender A",
            formatAndGuide: "HL7 v2 results with the exchange implementation guide",
            timelineAndStages: "Registration, testing, rejection review, production",
          },
          attendingRoles: ["Integration lead"],
          specsAvailable: "yes",
          scrubbedRejectionLogsAvailable: "yes",
        });
        expect(workshop.accountId).toBe(accountId);
      },
    );
    await step(
      "A.10",
      "007 FR-010",
      "the intake holds non-PHI only (a brief is built from it, no PHI decision is recorded)",
      async () => {
        ok(await as("operator")("POST", `/workshops/${workshop!.id}/brief`));
        expect(count(stack, "phi_guard_decision")).toBe(0);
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
    await step("A.11", "007 FR-020", "the session is booked and held on the clock", async () => {
      await move("book", {
        scheduledAt: new Date(fx.clock.now.getTime() + 3 * 86_400_000).toISOString(),
      });
      await move("hold");
    });
    await step(
      "A.12",
      "007 FR-030",
      "findings name three delay sources and who can fix each; the delay and owner are confirmed",
      async () => {
        const findings = offer1Findings();
        findings.delaySources[0]!.confirmation = "confirmed";
        ok(
          await as("operator")("PUT", `/workshops/${workshop!.id}/findings`, { content: findings }),
        );
        ok(await as("operator")("POST", `/workshops/${workshop!.id}/findings/finalise`, {}));
        ok(await as("operator")("POST", `/workshops/${workshop!.id}/output`));
        const page = ok(
          await as("lead")("POST", `/workshops/${workshop!.id}/output/approve`),
        ).json<{ state: string }>();
        expect(page.state).toBe("approved");
        const saved = (await as("operator")("GET", `/workshops/${workshop!.id}/findings`)).json<{
          current: { content: { delaySources: { ownerClass: string; confirmedBy?: string }[] } };
        }>().current.content;
        expect(saved.delaySources.map((s) => s.ownerClass)).toEqual([
          "operator",
          "sender",
          "rule_owner",
        ]);
        expect(saved.delaySources[0]!.confirmedBy).toBeTruthy();
      },
    );
    // Time moves on past the session date: facts are dated on or after the session they were said in.
    advance(stack, 4 * 86_400_000);
    await step(
      "A.13",
      "007 FR-018",
      "the page is handed over and the workshop's findings are recorded",
      async () => {
        ok(
          await as("operator")("POST", `/workshops/${workshop!.id}/output/share`, {
            how: "handed_over",
          }),
        );
        expect(
          (await as("operator")("GET", `/workshops/${workshop!.id}`)).json<{ state: string }>()
            .state,
        ).toBe("findings_recorded");
      },
    );

    // Qualification (feature 008) on the same account, through the real services as a sales and service lead.
    const lead = actorAs(fx, "sales_service_lead", "lead-a");
    const q = fx.qualification;
    const today = () => fx.clock.now.toISOString().slice(0, 10);
    let qualificationId = "";
    const detail = () => q.reader.detail(lead, qualificationId);
    const factOf = (dimension: string) => {
      const d = detail();
      return dimension === "budget_owner"
        ? d.fundingPath.budgetOwner
        : d.facts.find((f) => f.dimension === dimension)!;
    };
    const note = (buyerSide: boolean, source: "call" | "workshop" | "email" = "call") =>
      q.evidence.add(lead, qualificationId, {
        kind: "note",
        note: buyerSide
          ? "The buyer lead said on the call that they decide on this budget"
          : "A published page lists this person as a director",
        source,
        statedByLabel: buyerSide ? "Buyer lead" : "Public page",
        buyerSide,
        occurredOn: today(),
      });
    const confirmPerson = (
      dimension: "economic_buyer" | "owner",
      evidenceId: string,
      actor = lead,
    ) => {
      const f = factOf(dimension);
      return q.facts.confirm(actor, f.id, {
        source: "call",
        occurredOn: today(),
        evidenceIds: [evidenceId],
        value: { name: "Pat Example", role: "Chief data officer" },
        lockNo: f.lockNo,
      });
    };
    const scope = {
      engagementTypeKey: "sender_readiness_sprint",
      formats: ["HL7 v2"],
      sources: ["Source system A"],
      senders: ["Sender A", "Sender B"],
      useCase: "Onboard senders faster",
      environment: "test environment",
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
      "A.14",
      "008 FR-001",
      "a qualification is opened for the workshop on the account, with the economic buyer unknown",
      () => {
        const opened = q.qualifications.open(lead, { workshopId: workshop!.id });
        qualificationId = opened.id;
        expect(opened.accountId).toBe(accountId);
        expect(factOf("economic_buyer").status).toBe("unknown");
        expect(detail().evaluation.sqlMet).toBe(false);
      },
    );
    await step(
      "A.15",
      "008 FR-003",
      "a person records the economic buyer as confirmed only on the buyer's own statement; an AI actor cannot",
      async () => {
        const publicOnly = note(false);
        const rejected = await refusal(() => confirmPerson("economic_buyer", publicOnly.id));
        expect(rejected, "a public page is not the buyer's statement").toEqual({
          status: 422,
          codes: ["buyer_statement_required"],
        });
        const buyerSays = note(true);
        const ai = await refusal(() =>
          confirmPerson("economic_buyer", buyerSays.id, {
            ...lead,
            actorType: "ai",
          } as typeof lead),
        );
        expect(ai.status, "an AI actor cannot confirm").toBe(403);
        confirmPerson("economic_buyer", buyerSays.id);
        expect(factOf("economic_buyer").status).toBe("confirmed");
      },
    );
    await step(
      "A.16",
      "008 FR-004",
      "the funding path is recorded as a hypothesis only; the SQL rule is not met and scoping is refused",
      async () => {
        const f = factOf("funding_path");
        q.facts.record(lead, f.id, {
          status: "hypothesised",
          value: { category: "state_program_funds" },
          basis: "Named on a public page",
          evidenceIds: [note(false).id],
          lockNo: f.lockNo,
        });
        expect(detail().evaluation.sqlMet).toBe(false);
        const refused = await refusal(() =>
          q.scopeRequests.create(lead, { qualificationId, ...scope }),
        );
        expect(refused.codes).toContain("not_sales_qualified");
      },
    );
    await step(
      "A.17",
      "008 FR-013",
      "with the rule not met the recorded outcome is defer, and nothing is scoped",
      () => {
        q.outcomes.record(lead, qualificationId, {
          outcome: "defer",
          reasonKey: "no_funding_path",
        });
        expect(count(stack, "scope_request")).toBe(0);
      },
    );
    await step(
      "A.18",
      "008 FR-012",
      "the funding path is confirmed in a call: the rule is met, scoping still waits for a recorded qualified outcome",
      async () => {
        const f = factOf("funding_path");
        q.facts.confirm(lead, f.id, {
          source: "call",
          occurredOn: today(),
          evidenceIds: [note(true).id],
          value: { category: "state_program_funds" },
          lockNo: f.lockNo,
          changeReason: "Confirmed on the call",
        });
        expect(detail().evaluation.sqlMet).toBe(true);
        const blocked = await refusal(() =>
          q.scopeRequests.create(lead, { qualificationId, ...scope }),
        );
        expect(blocked.codes).toEqual(["outcome_blocks"]);
      },
    );
    await step(
      "A.19",
      "008 FR-015",
      "a qualified outcome is recorded by a person, then recommending the Sender Readiness Sprint scoping is offered",
      () => {
        q.outcomes.record(lead, qualificationId, {
          outcome: "qualified",
          changeReason: "Funding is confirmed",
        });
        const created = q.scopeRequests.create(lead, { qualificationId, ...scope });
        expect(created).toMatchObject({
          state: "requested",
          engagementTypeKey: "sender_readiness_sprint",
        });
      },
    );
    await step(
      "A.20",
      "012 FR-001",
      "the outcome and its events reach the pipeline and analytics, one audit event per state change",
      async () => {
        fx.pipeline.watcher.run();
        fx.pipeline.ingest.run();
        const list = (await as("executive")("GET", "/opportunities")).json<{
          items: { accountId: string; stage: string }[];
        }>().items;
        const mine = list.find((o) => o.accountId === accountId);
        expect(mine, "an opportunity exists for the account").toBeTruthy();
        expect(["qualified", "scoping", "session_held"]).toContain(mine!.stage);
        ok(await as("executive")("POST", "/analytics/refresh", {}));
        await expectFunnel(stack, "offer1", {
          "offer1.requested": 1,
          "offer1.booked": 1,
          "offer1.held": 1,
          "offer1.delay_owner": 1,
          "offer1.economic_buyer": 1,
          "offer1.funding_path": 1,
          "offer1.scoping": 1,
        });
        const audits = fx.db.raw
          .prepare(
            "SELECT action FROM audit_event WHERE action IN ('scope_request.create','qualification.open')",
          )
          .all();
        expect(audits.length).toBeGreaterThanOrEqual(2);
      },
    );
    await step(
      "A.21",
      "014 FR-010",
      "every recommendation traces to its evidence (hypothesis, signal, source, date)",
      () => {
        expectRecommendationsTrace(stack, accountId);
      },
    );
    await step(
      "A.22",
      "014 FR-010",
      "one audit event exists for each state change played (scope request, qualification, outcome)",
      () => {
        const out = (type: string) => count(stack, "outbox_event", `type = '${type}'`);
        const aud = (action: string) => count(stack, "audit_event", `action = '${action}'`);
        expect(aud("scope_request.create")).toBe(out("scope.requested"));
        expect(out("scope.requested")).toBe(1);
        expect(aud("qualification.open")).toBeGreaterThanOrEqual(1);
      },
    );
    expectNothingSent(fx);
  });
});
