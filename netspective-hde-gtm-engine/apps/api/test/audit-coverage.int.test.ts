import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  DEFAULT_ICP_DEFINITIONS,
  DEFAULT_PHRASE_RULES,
  FOUNDATION_ROLE_PERMISSIONS,
  RULE_SET_V1,
} from "@gtm/domain";
import { buildIdentityFixture, type IdentityFixture } from "../test-support/identity-fixture.js";
import { seedLinkedIntake } from "../test-support/workshop-seed.js";
import { offer1Findings } from "../test-support/workshop-findings.js";
import {
  actorAs,
  partsWith,
  seedApproved,
  seedAsset,
  seedCampaign,
  seedOpportunity,
} from "../test-support/content-http-flow.js";
import { contentSeed } from "../test-support/content-seed.js";

// SC-002 and FR-010/011 across ALL routes (task T055). The route list comes from Fastify's registry, so
// a state-changing route added without an entry in DRIVERS fails this test.

let fx: IdentityFixture;
beforeEach(async () => {
  fx = await buildIdentityFixture();
});
afterEach(async () => {
  await fx.app.close();
});

let seq = 0;
const target = (fx: IdentityFixture) =>
  fx.makeUser(`target${seq++}@example.org`, ["gtm_operator"]).then((u) => u.id);

interface Call {
  url: string;
  payload?: unknown;
  contentType?: string;
  /** Role used for the forbidden attempt when gtm_operator is itself allowed on the route. */
  forbiddenRole?: "read_only_executive";
  /** Success audit events one call writes (default 1; starting a run also records the queued job). */
  successEvents?: number;
}

const DRIVERS: Record<string, (fx: IdentityFixture) => Promise<Call>> = {
  "POST /api/v1/users": async () => ({
    url: "/api/v1/users",
    payload: { email: "invited@example.org" },
  }),
  "PUT /api/v1/users/:userId/roles": async (f) => ({
    url: `/api/v1/users/${await target(f)}/roles`,
    payload: { roles: ["research_analyst"] },
  }),
  "POST /api/v1/users/:userId/deactivate": async (f) => ({
    url: `/api/v1/users/${await target(f)}/deactivate`,
  }),
  "POST /api/v1/users/:userId/reactivate": async (f) => {
    const id = await target(f);
    f.db.raw.prepare("UPDATE \"user\" SET status = 'deactivated' WHERE id = ?").run(id);
    return { url: `/api/v1/users/${id}/reactivate` };
  },
};

const held = (f: IdentityFixture) =>
  f.db.transaction((tx) =>
    f.quarantine.hold(tx, {
      entryPoint: "api_body",
      content: "synthetic held content",
      ruleIds: ["PHI.SSN"],
      guardVersion: "test",
    }),
  );
DRIVERS["POST /api/v1/quarantine-items/:id/content"] = async (f) => ({
  url: `/api/v1/quarantine-items/${held(f)}/content`,
  payload: { purpose: "coverage check" },
});
DRIVERS["POST /api/v1/quarantine-items/:id/release"] = async (f) => ({
  url: `/api/v1/quarantine-items/${held(f)}/release`,
  payload: { reason: "coverage check" },
});
DRIVERS["POST /api/v1/quarantine-items/:id/discard"] = async (f) => ({
  url: `/api/v1/quarantine-items/${held(f)}/discard`,
  payload: { reason: "coverage check" },
});

let accountSeq = 0;
function makeAccount(f: IdentityFixture): string {
  const id = `acct-${accountSeq++}`;
  const now = new Date().toISOString();
  f.db.raw
    .prepare(
      "INSERT INTO account (id, name, name_normalised, created_at, updated_at) VALUES (?,?,?,?,?)",
    )
    .run(id, `Coverage ${id}`, `coverage ${id}`, now, now);
  f.db.raw
    .prepare(
      "INSERT INTO account_classification (id, account_id, org_type, recorded_at) VALUES (?,?,?,?)",
    )
    .run(`cls-${id}`, id, "health_system", now);
  f.db.raw
    .prepare("INSERT INTO account_domain (id, account_id, domain, created_at) VALUES (?,?,?,?)")
    .run(`dom-${id}`, id, `${id}.example`, now);
  return id;
}

// Feature 002 routes. gtm_operator may use these, so the forbidden attempt uses a read-only role.
DRIVERS["POST /api/v1/accounts/import"] = async () => ({
  // A single invalid row: no account events, so the run summary is the one audit event.
  url: "/api/v1/accounts/import",
  contentType: "text/csv",
  payload: "name,type\n,health_system\n",
  forbiddenRole: "read_only_executive",
});
DRIVERS["PATCH /api/v1/accounts/:id"] = async (f) => ({
  url: `/api/v1/accounts/${makeAccount(f)}`,
  payload: { geography: "Coverage region" },
  forbiddenRole: "read_only_executive",
});
DRIVERS["PUT /api/v1/accounts/:id/domains/:domain/shared"] = async (f) => {
  const id = makeAccount(f);
  return {
    url: `/api/v1/accounts/${id}/domains/${id}.example/shared`,
    payload: { shared: true },
    forbiddenRole: "read_only_executive",
  };
};
DRIVERS["POST /api/v1/review-items/:id/decision"] = async (f) => {
  const a = makeAccount(f);
  const b = makeAccount(f);
  const id = `review-${a}`;
  f.db.raw
    .prepare(
      `INSERT INTO review_item (id, kind, subject_a, subject_b, reason_codes, pair_key,
         attribute_fingerprint, state, proposed_at) VALUES (?,?,?,?,?,?,?,?,?)`,
    )
    .run(id, "merge_candidate", a, b, "[]", `${a}:${b}`, "fp", "open", new Date().toISOString());
  return {
    url: `/api/v1/review-items/${id}/decision`,
    payload: { decision: "reject", reason: "coverage check" },
    forbiddenRole: "read_only_executive",
  };
};

// Feature 003 routes (signals, review, sources).
const signalActor = () => ({
  userId: "driver-user",
  actorType: "human" as const,
  correlationId: null,
});
let signalSeq = 0;
function makeSignal(f: IdentityFixture): string {
  return f.signals.record(signalActor(), {
    accountId: makeAccount(f),
    typeKey: "program_announcement",
    source: {
      sourceId: "default-source-official_publication",
      ref: "https://example.org/coverage",
    },
    observation: `Coverage signal ${signalSeq++} observation text`,
    observedAt: new Date().toISOString(),
  }).signal.id;
}
DRIVERS["POST /api/v1/signals"] = async (f) => ({
  url: "/api/v1/signals",
  payload: {
    accountId: makeAccount(f),
    typeKey: "program_announcement",
    source: { sourceId: "default-source-official_publication", ref: "https://example.org/driver" },
    observation: "A program was announced for coverage",
    observedAt: new Date().toISOString(),
  },
  forbiddenRole: "read_only_executive",
});
DRIVERS["POST /api/v1/signals/:id/review"] = async (f) => ({
  url: `/api/v1/signals/${makeSignal(f)}/review`,
  payload: { decision: "approve" },
});
DRIVERS["POST /api/v1/signal-sources"] = async () => ({
  url: "/api/v1/signal-sources",
  payload: { name: "Coverage source", kind: "third_party" },
  forbiddenRole: "read_only_executive",
});
DRIVERS["PATCH /api/v1/signal-sources/:id"] = async () => ({
  url: "/api/v1/signal-sources/default-source-official_publication",
  payload: { excerptMaxChars: 100 },
});
DRIVERS["PUT /api/v1/signal-sources/:id/availability"] = async () => ({
  url: "/api/v1/signal-sources/default-source-third_party/availability",
  payload: { available: false },
});

// Feature 004 routes (research, interpretation, source rules, hypotheses).
const human = () => ({ userId: "driver-user", actorType: "human" as const, correlationId: null });
const driverSignal = (f: IdentityFixture, accountId: string) => {
  const n = signalSeq++;
  // A distinct inline source per signal keeps near-identical driver texts from merging into one signal.
  return f.signals.record(human(), {
    accountId,
    typeKey: "onboarding_delay",
    source: { name: `Driver source ${n}`, kind: "other", ref: `https://example.org/driver/${n}` },
    observation: `Driver signal ${n} about onboarding delays`,
    observedAt: new Date().toISOString(),
  }).signal.id;
};
const driverHypothesis = (f: IdentityFixture, accountId = makeAccount(f)) =>
  f.research.hypotheses.create(human(), accountId, {
    statement: "Sender onboarding delays may be slowing intake for this account.",
    category: "onboarding_friction",
    supportingSignalIds: [driverSignal(f, accountId)],
    confidence: { band: "low", explanation: "Driver evidence only." },
  }).id;
const driverProposal = (f: IdentityFixture) => {
  const accountId = makeAccount(f);
  const sig = driverSignal(f, accountId);
  const runId = `run-${accountId}`;
  const at = new Date().toISOString();
  f.db.raw
    .prepare(
      "INSERT INTO research_run (id, account_id, started_by, trigger, state, max_sources, max_cost_micros, summary_json, created_at) VALUES (?,?,?,?,?,?,?,?,?)",
    )
    .run(runId, accountId, "u", "manual", "completed", 10, 2000000, "{}", at);
  const id = `prop-${accountId}`;
  f.db.raw
    .prepare(
      "INSERT INTO account_hypothesis (id, account_id, origin, acceptance, statement, proposed_statement, category, status, confidence_band, confidence_explanation, proposed_by_run_id, ai_model, ai_prompt_version_id, created_at, updated_at) VALUES (?,?,'ai','proposed','A proposed testable statement.','A proposed testable statement.','other',NULL,'low','weak',?,'m','prompt-hypothesis-propose-1.0.0',?,?)",
    )
    .run(id, accountId, runId, at, at);
  f.db.raw
    .prepare(
      "INSERT INTO hypothesis_evidence (id, hypothesis_id, signal_id, role, linked_by_type, linked_at) VALUES (?,?,?,?,'ai',?)",
    )
    .run(`ev-${id}`, id, sig, "supporting", at);
  return id;
};
DRIVERS["POST /api/v1/accounts/:id/research"] = async (f) => ({
  url: `/api/v1/accounts/${makeAccount(f)}/research`,
  payload: { maxSources: 3 },
  forbiddenRole: "read_only_executive",
  successEvents: 2,
});
DRIVERS["PUT /api/v1/accounts/:id/research/schedule"] = async (f) => ({
  url: `/api/v1/accounts/${makeAccount(f)}/research/schedule`,
  payload: { enabled: true, cadence: "weekly" },
  forbiddenRole: "read_only_executive",
});
DRIVERS["POST /api/v1/research-runs/:id/cancel"] = async (f) => ({
  url: `/api/v1/research-runs/${f.research.research.startRun(human(), makeAccount(f), {}).id}/cancel`,
  forbiddenRole: "read_only_executive",
});
DRIVERS["POST /api/v1/research-runs/:id/acknowledge"] = async (f) => {
  const accountId = makeAccount(f);
  const id = `attn-${accountId}`;
  f.db.raw
    .prepare(
      "INSERT INTO research_run (id, account_id, started_by, trigger, state, max_sources, max_cost_micros, created_at) VALUES (?,?,?,?,?,?,?,?)",
    )
    .run(id, accountId, "u", "manual", "needs_attention", 10, 2000000, new Date().toISOString());
  return {
    url: `/api/v1/research-runs/${id}/acknowledge`,
    payload: { note: "Looked at it; keeping it open." },
    forbiddenRole: "read_only_executive",
  };
};
DRIVERS["POST /api/v1/accounts/:id/problem-interpretations"] = async (f) => ({
  url: `/api/v1/accounts/${makeAccount(f)}/problem-interpretations`,
  payload: {
    statement: "Our pilot worked on demo data but failed on ours, and we cannot tell why.",
  },
  forbiddenRole: "read_only_executive",
});
DRIVERS["POST /api/v1/research-sources"] = async () => ({
  url: "/api/v1/research-sources",
  payload: {
    kind: "public_org_site",
    matchType: "host_suffix",
    pattern: `driver-${signalSeq++}.example`,
  },
});
DRIVERS["PATCH /api/v1/research-sources/:id"] = async (f) => {
  const id = `rule-${signalSeq++}`;
  f.db.raw
    .prepare(
      "INSERT INTO research_source_rule (id, kind, match_type, pattern, status, signal_source_kind, created_at) VALUES (?,?,?,?,?,?,?)",
    )
    .run(
      id,
      "public_org_site",
      "host",
      `${id}.example`,
      "enabled",
      "official_publication",
      new Date().toISOString(),
    );
  return { url: `/api/v1/research-sources/${id}`, payload: { status: "disabled" } };
};
DRIVERS["POST /api/v1/accounts/:id/hypotheses"] = async (f) => {
  const accountId = makeAccount(f);
  return {
    url: `/api/v1/accounts/${accountId}/hypotheses`,
    payload: {
      statement: "Sender onboarding delays may be slowing intake for this account.",
      category: "onboarding_friction",
      supportingSignalIds: [driverSignal(f, accountId)],
      confidence: { band: "low", explanation: "Driver evidence only." },
    },
    forbiddenRole: "read_only_executive",
  };
};
DRIVERS["PATCH /api/v1/hypotheses/:id"] = async (f) => ({
  url: `/api/v1/hypotheses/${driverHypothesis(f)}`,
  payload: { statement: "Sender onboarding delays may be slowing intake in several formats." },
  forbiddenRole: "read_only_executive",
});
DRIVERS["POST /api/v1/hypotheses/:id/accept"] = async (f) => ({
  url: `/api/v1/hypotheses/${driverProposal(f)}/accept`,
  forbiddenRole: "read_only_executive",
});
DRIVERS["POST /api/v1/hypotheses/:id/dismiss"] = async (f) => ({
  url: `/api/v1/hypotheses/${driverProposal(f)}/dismiss`,
  forbiddenRole: "read_only_executive",
});
DRIVERS["POST /api/v1/hypotheses/:id/evidence"] = async (f) => {
  const accountId = makeAccount(f);
  const id = driverHypothesis(f, accountId);
  return {
    url: `/api/v1/hypotheses/${id}/evidence`,
    payload: { signalId: driverSignal(f, accountId), role: "contradictory" },
    forbiddenRole: "read_only_executive",
  };
};
DRIVERS["POST /api/v1/hypotheses/:id/assumptions"] = async (f) => ({
  url: `/api/v1/hypotheses/${driverHypothesis(f)}/assumptions`,
  payload: { text: "The pilot needs a small set of named fields." },
  forbiddenRole: "read_only_executive",
});

// Feature 005 routes (claims, offers, capacity, scores, paid engagement types, capabilities). The services
// check permissions and audit refusals, so a signed-in reader gets exactly one denied event.
const cat = () => ({
  userId: "coverage-driver",
  actorType: "human" as const,
  correlationId: null,
  permissions: FOUNDATION_ROLE_PERMISSIONS.administrator,
});
const draftClaim = (f: IdentityFixture, text = "We review sender feeds weekly.") =>
  f.catalogue.claims.draft(cat(), { text }).id;
const claimWithEvidence = (f: IdentityFixture) => {
  const id = draftClaim(f);
  f.catalogue.claims.addEvidence(cat(), id, {
    kind: "document",
    reference: "report-1",
    owner: "Owner",
  });
  return id;
};
const dayToday = () => new Date().toISOString().slice(0, 10);
const reader = { forbiddenRole: "read_only_executive" as const };

DRIVERS["POST /api/v1/claims"] = async () => ({
  url: "/api/v1/claims",
  payload: { text: "We review sender feeds weekly." },
  ...reader,
});
DRIVERS["POST /api/v1/claims/dispositions"] = async () => ({
  url: "/api/v1/claims/dispositions",
  payload: {
    sentence: "Our SOC 2 reading list is public.",
    ruleId: "soc2",
    reason: "A reading list",
  },
  ...reader,
});
DRIVERS["POST /api/v1/claims/:id/evidence"] = async (f) => ({
  url: `/api/v1/claims/${draftClaim(f)}/evidence`,
  payload: { kind: "document", reference: "report-1", owner: "Owner" },
  ...reader,
});
DRIVERS["POST /api/v1/claims/:id/evidence/:evidenceId/withdraw"] = async (f) => {
  const id = claimWithEvidence(f);
  const evidenceId = f.catalogue.claims.get(cat(), id).evidence[0]!.id;
  return { url: `/api/v1/claims/${id}/evidence/${evidenceId}/withdraw`, ...reader };
};
DRIVERS["POST /api/v1/claims/:id/review"] = async (f) => ({
  url: `/api/v1/claims/${claimWithEvidence(f)}/review`,
  payload: { decision: "approve", note: "Checked it" },
  ...reader,
});
DRIVERS["POST /api/v1/claims/:id/withdraw"] = async (f) => ({
  url: `/api/v1/claims/${draftClaim(f)}/withdraw`,
  payload: { note: "No longer needed" },
  ...reader,
});
DRIVERS["PUT /api/v1/restricted-phrases"] = async (f) => ({
  url: "/api/v1/restricted-phrases",
  payload: {
    rules: DEFAULT_PHRASE_RULES,
    reviewerId: (await f.makeUser(`reviewer-${Math.random()}@example.org`, ["sales_service_lead"]))
      .id,
    note: "No change, republish",
  },
  ...reader,
});
DRIVERS["PATCH /api/v1/offers/:id"] = async () => ({
  url: "/api/v1/offers/offer-2",
  payload: { lockNo: 1, reason: "A small change", patch: { name: "Changed name" } },
  ...reader,
});
DRIVERS["POST /api/v1/offers/:id/versions/:versionNo/status"] = async () => ({
  url: "/api/v1/offers/offer-2/versions/1/status",
  payload: { to: "internally_reviewed", note: "Reviewed" },
  ...reader,
});
DRIVERS["POST /api/v1/offers/:id/limitations/:limitationId/acknowledge"] = async () => ({
  url: "/api/v1/offers/offer-7/limitations/limitation-offer-7-evaluation/acknowledge",
  ...reader,
});
DRIVERS["PUT /api/v1/offers/:id/capacity"] = async () => ({
  url: "/api/v1/offers/offer-6/capacity",
  payload: { periodKind: "month", limitSessions: 4, reason: "More room" },
  ...reader,
});
DRIVERS["POST /api/v1/offers/:id/bookings"] = async () => ({
  url: "/api/v1/offers/offer-6/bookings",
  payload: { sessionDate: dayToday() },
  ...reader,
});
DRIVERS["PATCH /api/v1/offers/:id/bookings/:bookingId"] = async (f) => ({
  url: `/api/v1/offers/offer-6/bookings/${f.catalogue.bookings.record(cat(), "offer-6", { sessionDate: dayToday() }).id}`,
  payload: { state: "held" },
  ...reader,
});
DRIVERS["PUT /api/v1/offer-scores"] = async (f) => {
  f.catalogue.scores.addCriterion(cat(), {
    key: "coverage_pull",
    label: "Buyer pull",
    position: 1,
  });
  return {
    url: "/api/v1/offer-scores",
    payload: { offerId: "offer-1", criterionKey: "coverage_pull", score: 3 },
    ...reader,
  };
};
DRIVERS["PATCH /api/v1/paid-engagement-types/:key"] = async () => ({
  url: "/api/v1/paid-engagement-types/input_audit",
  payload: { lockNo: 1, scope: ["one use case"] },
  ...reader,
});
DRIVERS["POST /api/v1/paid-engagement-types/:key/deliverables"] = async () => ({
  url: "/api/v1/paid-engagement-types/input_audit/deliverables",
  payload: { text: "A weekly status call" },
  ...reader,
});
DRIVERS["POST /api/v1/paid-engagement-types/:key/deliverables/:deliverableId/decision"] = async (
  f,
) => {
  const type = f.catalogue.paidTypes.proposeDeliverable(cat(), "input_audit", {
    text: "A weekly status call",
  });
  const id = type.deliverables.find((d) => d.text === "A weekly status call")!.id;
  return {
    url: `/api/v1/paid-engagement-types/input_audit/deliverables/${id}/decision`,
    payload: { decision: "approve", note: "Agreed" },
    ...reader,
  };
};
DRIVERS["PATCH /api/v1/service-capabilities/:id"] = async () => ({
  url: "/api/v1/service-capabilities/capability-01",
  payload: { lockNo: 1, attributes: { name: "Coverage name" } },
  ...reader,
});
DRIVERS["POST /api/v1/service-capabilities/:id/evidence"] = async () => ({
  url: "/api/v1/service-capabilities/capability-01/evidence",
  payload: { basisKind: "delivery_record", reference: "rec-1" },
  ...reader,
});
DRIVERS["POST /api/v1/service-capabilities/:id/delivery-examples"] = async () => ({
  url: "/api/v1/service-capabilities/capability-01/delivery-examples",
  payload: { text: "An internal delivery note" },
  ...reader,
});
DRIVERS["PUT /api/v1/service-capabilities/:id/offers/:offerId"] = async () => ({
  url: "/api/v1/service-capabilities/capability-01/offers/offer-1",
  ...reader,
});
DRIVERS["DELETE /api/v1/service-capabilities/:id/offers/:offerId"] = async (f) => {
  f.catalogue.capabilities.link(cat(), "capability-01", "offer-1");
  return { url: "/api/v1/service-capabilities/capability-01/offers/offer-1", ...reader };
};
DRIVERS["PUT /api/v1/service-capabilities/:id/public-claim-status"] = async (f) => {
  const caps = f.catalogue.capabilities;
  caps.update(cat(), "capability-02", {
    lockNo: 1,
    attributes: {
      name: "Mapping",
      description: "Maps clinical documents to FHIR.",
      inputTypes: ["CCDA"],
      outputTypes: ["FHIR"],
      buyerProblems: ["Unclear mapping"],
      limitations: ["Needs samples"],
      requiredExpertise: "Interoperability engineer",
      potentialPaidTypeKey: "input_audit",
    },
  });
  caps.addEvidence(cat(), "capability-02", { basisKind: "delivery_record", reference: "rec-2" });
  const claimId = "claim-coverage-approved";
  const at = new Date().toISOString();
  f.db.raw
    .prepare(
      "INSERT INTO claim (id, text, declared_class, effective_class, status, drafted_by, drafted_at, version_no) VALUES (?, 'We map documents to FHIR.', NULL, 'general', 'approved', 'someone', ?, 1)",
    )
    .run(claimId, at);
  f.db.raw
    .prepare(
      "INSERT INTO claim_evidence (id, claim_id, kind, reference, owner, added_by, added_at, expires_at) VALUES ('ev-coverage', ?, 'document', 'doc', 'owner', 'someone', ?, '2099-01-01T00:00:00.000Z')",
    )
    .run(claimId, at);
  return {
    url: "/api/v1/service-capabilities/capability-02/public-claim-status",
    payload: { status: "approved", claimId },
    ...reader,
  };
};

// Feature 007 routes (workshops). Operators may change workshops, so the forbidden attempt uses a read-only
// role. A booking also writes the feature 005 booking record.
const workshopActor = (f: IdentityFixture) => ({
  userId: "seed-lead",
  actorType: "human" as const,
  correlationId: null,
  permissions: FOUNDATION_ROLE_PERMISSIONS.administrator,
  now: () => f.clock.now,
});
const makeWorkshop = (f: IdentityFixture) =>
  f.workshops.workshops.convert(workshopActor(f), seedLinkedIntake(f.db).requestId);
DRIVERS["POST /api/v1/workshops"] = async (f) => ({
  url: "/api/v1/workshops",
  payload: { requestId: seedLinkedIntake(f.db).requestId },
  forbiddenRole: "read_only_executive",
});
DRIVERS["POST /api/v1/workshops/:id/transition"] = async (f) => ({
  url: `/api/v1/workshops/${makeWorkshop(f).id}/transition`,
  payload: { action: "book", lockNo: 1, scheduledAt: f.clock.now.toISOString() },
  forbiddenRole: "read_only_executive",
  successEvents: 2,
});
DRIVERS["POST /api/v1/workshops/:id/participants"] = async (f) => ({
  url: `/api/v1/workshops/${makeWorkshop(f).id}/participants`,
  payload: { side: "delivery", displayName: "Delivery Engineer" },
  forbiddenRole: "read_only_executive",
});
DRIVERS["DELETE /api/v1/workshops/:id/participants/:participantId"] = async (f) => {
  const id = makeWorkshop(f).id;
  const participant = f.workshops.participants.add(workshopActor(f), id, {
    side: "buyer",
    displayName: "Integration Lead",
  });
  return {
    url: `/api/v1/workshops/${id}/participants/${participant.id}`,
    forbiddenRole: "read_only_executive",
  };
};

DRIVERS["POST /api/v1/workshops/:id/artifacts"] = async (f) => ({
  url: `/api/v1/workshops/${makeWorkshop(f).id}/artifacts`,
  payload: { kind: "specification", title: "Interface specification", reference: "Shared drive" },
  forbiddenRole: "read_only_executive",
});
// Only a quarantine reviewer may decide, so the operator's attempt is the forbidden one. The decision is
// recorded on the quarantine item and on the artifact.
DRIVERS["POST /api/v1/workshop-artifacts/:artifactId/decision"] = async (f) => {
  const held = await f.workshops.artifacts.record(workshopActor(f), makeWorkshop(f).id, {
    kind: "scrubbed_rejection_log",
    title: "Rejection log",
    content: "Applicant SSN 000-12-3456 was submitted with the request.",
  });
  return {
    url: `/api/v1/workshop-artifacts/${held.id}/decision`,
    payload: { decision: "discard", reason: "Coverage check" },
    successEvents: 2,
  };
};

// Offer 1 takes three sessions a week, so each coverage workshop gets a week of its own.
let workshopWeek = 0;
async function heldWorkshop(f: IdentityFixture) {
  const made = makeWorkshop(f);
  const actor = workshopActor(f);
  await f.workshops.workshops.transition(actor, made.id, {
    action: "book",
    lockNo: 1,
    scheduledAt: new Date(f.clock.now.getTime() + ++workshopWeek * 7 * 86_400_000).toISOString(),
  });
  return f.workshops.workshops.transition(actor, made.id, { action: "hold", lockNo: 2 });
}
DRIVERS["PUT /api/v1/workshops/:id/findings"] = async (f) => ({
  url: `/api/v1/workshops/${(await heldWorkshop(f)).id}/findings`,
  payload: { content: offer1Findings() },
  forbiddenRole: "read_only_executive",
});
DRIVERS["POST /api/v1/workshops/:id/findings/finalise"] = async (f) => {
  const { id } = await heldWorkshop(f);
  f.workshops.findings.save(workshopActor(f), id, { content: offer1Findings() });
  return {
    url: `/api/v1/workshops/${id}/findings/finalise`,
    payload: {},
    forbiddenRole: "read_only_executive",
  };
};
DRIVERS["POST /api/v1/workshops/:id/findings/suggest"] = async (f) => {
  const held = await heldWorkshop(f);
  f.workshopRules.push({
    task: "synthesis",
    whenTextIncludes: [held.id],
    respond: {
      entityIds: { workshopId: held.id, accountId: held.accountId },
      items: [],
      confidence: "low",
      rationale: "Nothing was found.",
      reviewStatus: "unreviewed",
    },
    repeat: true,
  });
  return {
    url: `/api/v1/workshops/${held.id}/findings/suggest`,
    payload: { notes: "Synthetic session notes with nothing to suggest." },
    forbiddenRole: "read_only_executive",
  };
};

DRIVERS["POST /api/v1/workshops/:id/brief"] = async (f) => ({
  url: `/api/v1/workshops/${makeWorkshop(f).id}/brief`,
  forbiddenRole: "read_only_executive",
});
DRIVERS["POST /api/v1/workshops/:id/brief/:briefId/review"] = async (f) => {
  const { id } = makeWorkshop(f);
  const brief = await f.workshops.briefs.generate(workshopActor(f), id);
  return {
    url: `/api/v1/workshops/${id}/brief/${brief.id}/review`,
    forbiddenRole: "read_only_executive",
  };
};

async function finalisedWorkshop(f: IdentityFixture) {
  const { id } = await heldWorkshop(f);
  f.workshops.findings.save(workshopActor(f), id, { content: offer1Findings() });
  f.workshops.findings.finalise(workshopActor(f), id);
  return id;
}
async function draftedWorkshop(f: IdentityFixture) {
  const id = await finalisedWorkshop(f);
  const draft = f.workshops.outputs.generate(workshopActor(f), id);
  return { id, draft };
}
DRIVERS["POST /api/v1/workshops/:id/output"] = async (f) => ({
  url: `/api/v1/workshops/${await finalisedWorkshop(f)}/output`,
  forbiddenRole: "read_only_executive",
});
DRIVERS["PUT /api/v1/workshops/:id/output"] = async (f) => {
  const { id, draft } = await draftedWorkshop(f);
  const { title, summary, nextStep, inScope, outOfScope } = draft.sections;
  return {
    url: `/api/v1/workshops/${id}/output`,
    payload: {
      baseRevisionNo: draft.revisionNo,
      sections: { title, summary, nextStep, inScope, outOfScope },
    },
    forbiddenRole: "read_only_executive",
  };
};
// An operator may edit a page but not approve it, so the operator's attempt is the forbidden one.
DRIVERS["POST /api/v1/workshops/:id/output/approve"] = async (f) => ({
  url: `/api/v1/workshops/${(await draftedWorkshop(f)).id}/output/approve`,
});
DRIVERS["POST /api/v1/workshops/:id/output/share"] = async (f) => {
  const { id } = await draftedWorkshop(f);
  await f.workshops.outputs.approve(workshopActor(f), id);
  return {
    url: `/api/v1/workshops/${id}/output/share`,
    payload: { how: "handed_over" },
    forbiddenRole: "read_only_executive",
  };
};

DRIVERS["POST /api/v1/workshops/:id/effort"] = async (f) => ({
  url: `/api/v1/workshops/${makeWorkshop(f).id}/effort`,
  payload: { prepHours: 2, sessionHours: 1, people: 1 },
  forbiddenRole: "read_only_executive",
});

/** Routes that cannot be driven through the fake issuer (none yet; webhook ingress arrives with US5). */
// Feature 006 routes (recommendations and routing rule sets). Operators may recommend, so the forbidden
// attempt for those uses a read-only role; rule set changes are forbidden to operators.
const seedActor = (f: IdentityFixture) => ({
  userId: "seed-lead",
  actorType: "human" as const,
  correlationId: null,
  permissions: FOUNDATION_ROLE_PERMISSIONS.administrator,
  now: () => f.clock.now,
});
async function pendingRecommendation(f: IdentityFixture): Promise<string> {
  const account = makeAccount(f);
  const r = await f.routing.recommendations.recommend(seedActor(f), { accountId: account });
  return r.id;
}
DRIVERS["POST /api/v1/accounts/:id/offer-recommendations"] = async (f) => ({
  url: `/api/v1/accounts/${makeAccount(f)}/offer-recommendations`,
  payload: {},
  forbiddenRole: "read_only_executive",
});
DRIVERS["POST /api/v1/offer-recommendations/:id/review"] = async (f) => ({
  url: `/api/v1/offer-recommendations/${await pendingRecommendation(f)}/review`,
  payload: { decision: "dismiss", reason: "Coverage check" },
  forbiddenRole: "read_only_executive",
});
DRIVERS["POST /api/v1/routing-rule-sets"] = async () => ({
  url: "/api/v1/routing-rule-sets",
  payload: { rules: RULE_SET_V1.rules, reason: "Coverage check" },
});
DRIVERS["POST /api/v1/routing-rule-sets/:version/activate"] = async (f) => {
  const draft = f.routing.ruleSets.createDraft(seedActor(f), {
    rules: RULE_SET_V1,
    reason: "Coverage check",
  });
  return {
    url: `/api/v1/routing-rule-sets/${draft.version}/activate`,
    payload: { reason: "Coverage check" },
  };
};

DRIVERS["POST /api/v1/offers/:id/waitlist"] = async (f) => ({
  url: "/api/v1/offers/offer-6/waitlist",
  payload: { accountId: makeAccount(f), reason: "Offer 6 is full" },
  forbiddenRole: "read_only_executive",
});
DRIVERS["POST /api/v1/offers/:id/waitlist/:entryId/close"] = async (f) => {
  const entry = f.routing.waitlist.add(seedActor(f), "offer-6", {
    accountId: makeAccount(f),
    reason: "Offer 6 is full",
  });
  return {
    url: `/api/v1/offers/offer-6/waitlist/${entry.id}/close`,
    payload: { state: "released", reason: "A place opened" },
    forbiddenRole: "read_only_executive",
  };
};

// Feature 006: the request inbox and notice versions. Operators review; marketing approvers handle notices.
let requestSeq = 0;
function makeRequest(f: IdentityFixture): string {
  const id = `request-${requestSeq++}`;
  const offer = (
    f.db.raw.prepare("SELECT id FROM engagement_offer WHERE number = 5").get() as { id: string }
  ).id;
  f.db.raw
    .prepare(
      "INSERT INTO offer_request (id, offer_id, form_slug, kind, email_hash, submitted_at) VALUES (?,?,?,?,?,?)",
    )
    .run(
      id,
      offer,
      "ccda-to-fhir-mapping-decision-register",
      "download",
      `hash-${id}`,
      new Date().toISOString(),
    );
  const at = new Date().toISOString();
  f.db.raw
    .prepare(
      "INSERT OR IGNORE INTO notice_version (id, version, notice_text, consent_text, created_by, created_at, approved_by, approved_at) VALUES ('nv-cov', 1, 'Notice text for coverage.', 'Consent text.', 'someone', ?, 'other', ?)",
    )
    .run(at, at);
  f.db.raw
    .prepare(
      "INSERT INTO consent_record (id, request_id, email_hash, notice_version_id, consent_given, recorded_at) VALUES (?,?,?,?,1,?)",
    )
    .run(`cr-${id}`, id, `hash-${id}`, "nv-cov", at);
  return id;
}
DRIVERS["POST /api/v1/offer-requests/:id/review"] = async (f) => ({
  url: `/api/v1/offer-requests/${makeRequest(f)}/review`,
  payload: { action: "mark_reviewed" },
  forbiddenRole: "read_only_executive",
});
DRIVERS["POST /api/v1/notice-versions"] = async () => ({
  url: "/api/v1/notice-versions",
  payload: {
    noticeText: "A notice with enough words to be valid.",
    consentText: "I agree to be contacted.",
  },
});
DRIVERS["POST /api/v1/notice-versions/:id/approve"] = async (f) => {
  const id = `nv-${requestSeq++}`;
  f.db.raw
    .prepare(
      "INSERT INTO notice_version (id, version, notice_text, consent_text, created_by, created_at) VALUES (?, ?, 'Notice text for coverage.', 'Consent text.', 'someone', ?)",
    )
    .run(id, 1000 + requestSeq, new Date().toISOString());
  return { url: `/api/v1/notice-versions/${id}/approve`, payload: {} };
};

// Feature 008 routes (qualification, rules, scope requests). Every right is checked in the services, so a
// read-only caller gets exactly one denied event. Qualifications are opened with the services; a
// sales-qualified result is stored directly so the scope request drivers need no long walk.
const FACTS_DATE = (f: IdentityFixture) => f.clock.now.toISOString().slice(0, 10);
async function openQualification(
  f: IdentityFixture,
  session: "future" | "today" = "future",
  offer: 1 | 6 = 1,
) {
  const actor = workshopActor(f);
  const made =
    offer === 1
      ? makeWorkshop(f)
      : f.workshops.workshops.convert(actor, seedLinkedIntake(f.db, 6).requestId);
  await f.workshops.workshops.transition(actor, made.id, {
    action: "book",
    lockNo: 1,
    scheduledAt:
      session === "today"
        ? f.clock.now.toISOString()
        : new Date(f.clock.now.getTime() + ++workshopWeek * 7 * 86_400_000).toISOString(),
  });
  const held = await f.workshops.workshops.transition(actor, made.id, {
    action: "hold",
    lockNo: 2,
  });
  return f.qualification.qualifications.open(actor, { workshopId: held.id });
}
const factOf = (f: IdentityFixture, qualificationId: string, dimension: string) =>
  f.qualification.reader
    .detail(workshopActor(f), qualificationId)
    .facts.find((x) => x.dimension === dimension)!;
const noteFor = (f: IdentityFixture, qualificationId: string, buyerSide = true) =>
  f.qualification.evidence.add(workshopActor(f), qualificationId, {
    kind: "note",
    note: "The buyer lead said on the call that they decide on this",
    source: "call",
    statedByLabel: "Buyer lead",
    buyerSide,
    occurredOn: FACTS_DATE(f),
  });
const asSalesQualified = (f: IdentityFixture, qualificationId: string) => {
  const rule = f.db.raw
    .prepare(
      "SELECT id, version_no FROM sql_rule WHERE status = 'approved' ORDER BY version_no DESC LIMIT 1",
    )
    .get() as { id: string; version_no: number };
  f.db.raw
    .prepare(
      "INSERT INTO qualification_evaluation (id, qualification_id, rule_id, rule_version_no, offer_key, sql_met, conditions_json, facts_read_json, trigger, evaluated_by, evaluated_at) VALUES (?,?,?,?,'offer-1',1,'[]','[]','fact_change','seed-lead',?)",
    )
    .run(
      `ev-${qualificationId}`,
      qualificationId,
      rule.id,
      rule.version_no,
      new Date().toISOString(),
    );
};
const scope = {
  formats: ["HL7 v2"],
  sources: ["Source system A"],
  senders: ["Sender A"],
  useCase: "Onboard senders faster",
  environment: "test environment",
};
const qualifiedRequest = async (f: IdentityFixture) => {
  const q = await openQualification(f);
  asSalesQualified(f, q.id);
  return f.qualification.scopeRequests.create(workshopActor(f), {
    qualificationId: q.id,
    engagementTypeKey: "sender_readiness_sprint",
    ...scope,
  });
};
const draftFor = async (f: IdentityFixture) => {
  const q = await openQualification(f);
  f.workshopRules.push({
    task: "synthesis",
    whenTextIncludes: [q.id],
    repeat: true,
    respond: {
      entityIds: { qualificationId: q.id, accountId: q.accountId },
      verdict: "defer",
      proposedFacts: [
        {
          dimension: "impact",
          status: "hypothesised",
          value: { text: "New senders wait weeks" },
          evidenceIds: [],
          contradictoryEvidenceIds: [],
          noteQuotes: ["new senders wait weeks for it"],
          basis: "Said on the call",
        },
      ],
      confirmedFactIds: [],
      inferences: [],
      unknowns: [],
      confidence: "low",
      rationale: "Little is confirmed.",
      reviewStatus: "unreviewed",
    },
  });
  const notes = "On the call the delay is at rejection review and new senders wait weeks for it.";
  const draft = await f.qualification.assistant.request(workshopActor(f), {
    qualificationId: q.id,
    notes,
  });
  return { q, draft, notes };
};
DRIVERS["POST /api/v1/qualifications"] = async (f) => {
  const actor = workshopActor(f);
  const made = makeWorkshop(f);
  await f.workshops.workshops.transition(actor, made.id, {
    action: "book",
    lockNo: 1,
    scheduledAt: new Date(f.clock.now.getTime() + ++workshopWeek * 7 * 86_400_000).toISOString(),
  });
  const held = await f.workshops.workshops.transition(actor, made.id, {
    action: "hold",
    lockNo: 2,
  });
  return {
    url: "/api/v1/qualifications",
    payload: { workshopId: held.id },
    forbiddenRole: "read_only_executive",
  };
};
DRIVERS["POST /api/v1/qualifications/:id/problem-statements"] = async (f) => ({
  url: `/api/v1/qualifications/${(await openQualification(f)).id}/problem-statements`,
  payload: { statement: "Onboarding a new sender takes weeks of back and forth" },
  forbiddenRole: "read_only_executive",
});
DRIVERS["POST /api/v1/qualifications/:id/evidence"] = async (f) => ({
  url: `/api/v1/qualifications/${(await openQualification(f)).id}/evidence`,
  payload: {
    kind: "note",
    note: "The buyer lead said on the call that they decide on this",
    source: "call",
    statedByLabel: "Buyer lead",
    buyerSide: true,
    occurredOn: FACTS_DATE(f),
  },
  forbiddenRole: "read_only_executive",
});
DRIVERS["POST /api/v1/qualification-evidence/:id/flags"] = async (f) => ({
  url: `/api/v1/qualification-evidence/${noteFor(f, (await openQualification(f)).id).id}/flags`,
  payload: { reason: "A later call contradicted this" },
  forbiddenRole: "read_only_executive",
});
DRIVERS["PUT /api/v1/qualification-facts/:id"] = async (f) => {
  const q = await openQualification(f);
  const fact = factOf(f, q.id, "impact");
  return {
    url: `/api/v1/qualification-facts/${fact.id}`,
    payload: {
      status: "hypothesised",
      value: { text: "New senders wait weeks" },
      basis: "Said in the workshop",
      evidenceIds: [noteFor(f, q.id).id],
      lockNo: fact.lockNo,
    },
    forbiddenRole: "read_only_executive",
  };
};
DRIVERS["PATCH /api/v1/qualification-facts/:id/confirm"] = async (f) => {
  const q = await openQualification(f, "today");
  const fact = factOf(f, q.id, "champion");
  return {
    url: `/api/v1/qualification-facts/${fact.id}/confirm`,
    payload: {
      source: "call",
      occurredOn: FACTS_DATE(f),
      evidenceIds: [noteFor(f, q.id).id],
      value: { name: "Pat Example", role: "Integration lead" },
      lockNo: fact.lockNo,
    },
    forbiddenRole: "read_only_executive",
  };
};
DRIVERS["POST /api/v1/qualifications/:id/outcomes"] = async (f) => ({
  url: `/api/v1/qualifications/${(await openQualification(f)).id}/outcomes`,
  payload: { outcome: "not_qualified", reasonKey: "no_clear_owner" },
  forbiddenRole: "read_only_executive",
});
DRIVERS["POST /api/v1/qualifications/:id/scoping-calls"] = async (f) => ({
  url: `/api/v1/qualifications/${(await openQualification(f, "today", 6)).id}/scoping-calls`,
  payload: { calledOn: FACTS_DATE(f), attendees: "Lead, buyer lead" },
  forbiddenRole: "read_only_executive",
});
DRIVERS["POST /api/v1/qualification-assessments"] = async (f) => {
  const q = await openQualification(f);
  f.workshopRules.push({
    task: "synthesis",
    whenTextIncludes: [q.id],
    repeat: true,
    respond: {
      entityIds: { qualificationId: q.id, accountId: q.accountId },
      verdict: "defer",
      proposedFacts: [],
      confirmedFactIds: [],
      inferences: [],
      unknowns: [],
      confidence: "low",
      rationale: "Nothing to propose.",
      reviewStatus: "unreviewed",
    },
  });
  return {
    url: "/api/v1/qualification-assessments",
    payload: { qualificationId: q.id },
    forbiddenRole: "read_only_executive",
  };
};
DRIVERS["POST /api/v1/qualification-assessments/:id/accept"] = async (f) => ({
  url: `/api/v1/qualification-assessments/${(await draftFor(f)).draft.id}/accept`,
  payload: { dimensions: ["impact"] },
  forbiddenRole: "read_only_executive",
  successEvents: 2,
});
DRIVERS["POST /api/v1/qualification-assessments/:id/dismiss"] = async (f) => ({
  url: `/api/v1/qualification-assessments/${(await draftFor(f)).draft.id}/dismiss`,
  payload: {},
  forbiddenRole: "read_only_executive",
});
DRIVERS["POST /api/v1/sql-rules"] = async () => ({
  url: "/api/v1/sql-rules",
  payload: {
    content: { offers: { "offer-1": { conditions: ["economic_buyer_named_confirmed"] } } },
    rationale: "Offer 1 needs only the buyer",
  },
  forbiddenRole: "read_only_executive",
});
DRIVERS["POST /api/v1/sql-rules/:id/approve"] = async (f) => ({
  url: `/api/v1/sql-rules/${
    f.qualification.rules.propose(workshopActor(f), {
      content: { offers: { "offer-1": { conditions: ["economic_buyer_named_confirmed"] } } },
      rationale: "Offer 1 needs only the buyer",
    }).id
  }/approve`,
  payload: {},
  forbiddenRole: "read_only_executive",
});
DRIVERS["POST /api/v1/scope-requests"] = async (f) => {
  const q = await openQualification(f);
  asSalesQualified(f, q.id);
  return {
    url: "/api/v1/scope-requests",
    payload: { qualificationId: q.id, engagementTypeKey: "sender_readiness_sprint", ...scope },
    forbiddenRole: "read_only_executive",
  };
};
DRIVERS["POST /api/v1/scope-requests/:id/revisions"] = async (f) => {
  const request = await qualifiedRequest(f);
  return {
    url: `/api/v1/scope-requests/${request.id}/revisions`,
    payload: { ...scope, changeReason: "A second source was added", lockNo: request.lockNo },
    forbiddenRole: "read_only_executive",
  };
};
DRIVERS["POST /api/v1/scope-requests/:id/withdraw"] = async (f) => {
  const request = await qualifiedRequest(f);
  return {
    url: `/api/v1/scope-requests/${request.id}/withdraw`,
    payload: { reason: "The buyer changed plans", lockNo: request.lockNo },
    forbiddenRole: "read_only_executive",
  };
};

// Feature 009 routes (content, campaigns, email settings). Rights are checked in the services; the operator
// holds content.edit, campaigns.edit and campaigns.send, so those routes use the reader for the refusal.
const readerRole = "read_only_executive" as const;
DRIVERS["POST /api/v1/content-opportunities"] = async (f) => {
  const s = contentSeed(f.db, () => f.clock.now);
  const org = s.seedOrg("northvale");
  const hyp = s.hypothesis(org.id);
  return {
    url: "/api/v1/content-opportunities",
    payload: {
      icpKey: "icp1",
      personaKey: "integration_lead",
      offerId: "offer-1",
      substantivePoint: "Sender onboarding often slows at the rejection review step.",
      sources: [{ kind: "hypothesis", refId: hyp.id, role: "supporting" }],
    },
    forbiddenRole: readerRole,
  };
};
DRIVERS["POST /api/v1/content-opportunities/:id/transition"] = async (f) => ({
  url: `/api/v1/content-opportunities/${seedOpportunity(f).id}/transition`,
  payload: { to: "drafting", lockNo: 1 },
  forbiddenRole: readerRole,
});
DRIVERS["POST /api/v1/content-opportunities/:id/assets"] = async (f) => {
  const { op, claimId } = seedAsset(f);
  return {
    url: `/api/v1/content-opportunities/${op.id}/assets`,
    payload: { parts: partsWith(claimId) },
    forbiddenRole: readerRole,
  };
};
DRIVERS["POST /api/v1/content-opportunities/:id/drafts"] = async (f) => {
  const { op, claimId } = seedAsset(f);
  f.workshopRules.length = 0;
  f.workshopRules.push({
    task: "synthesis",
    whenTextIncludes: ["opportunity"],
    repeat: true,
    respond: {
      entityIds: { opportunityId: op.id },
      core: [
        { ref: "c1", kind: "substantive", text: "Rejection review is where onboarding slows." },
        {
          ref: "c2",
          kind: "fact",
          text: "Sender onboarding often stalls at the rejection review step.",
          claimId,
        },
        { ref: "c3", kind: "cta", text: "Would a working session help?" },
      ],
      persona: [],
      account: [],
      inferences: [],
      unknowns: [],
      confidence: "medium",
      rationale: "Draft.",
      reviewStatus: "unreviewed",
    },
  });
  return {
    url: `/api/v1/content-opportunities/${op.id}/drafts`,
    payload: {},
    forbiddenRole: readerRole,
  };
};
DRIVERS["PUT /api/v1/content-assets/:id"] = async (f) => {
  const { asset, claimId } = seedAsset(f);
  return {
    url: `/api/v1/content-assets/${asset.id}`,
    payload: { parts: partsWith(claimId), changeReason: "Tighter wording", lockNo: asset.lockNo },
    forbiddenRole: readerRole,
  };
};
DRIVERS["POST /api/v1/content-versions/:id/review"] = async (f) => ({
  url: `/api/v1/content-versions/${seedAsset(f).asset.versions[0]!.id}/review`,
  payload: { decision: "approved" },
});
DRIVERS["POST /api/v1/campaigns"] = async (f) => {
  const { campaign } = await seedCampaign(f, false);
  return {
    url: "/api/v1/campaigns",
    payload: {
      name: "Second wave",
      icpKey: "icp1",
      offerId: "offer-1",
      assetId: campaign.assetId,
      contentVersionNo: 1,
    },
    forbiddenRole: readerRole,
  };
};
DRIVERS["POST /api/v1/campaigns/:id/recipients"] = async (f) => {
  const { campaign, contactId } = await seedCampaign(f);
  const { campaign: other } = await seedCampaign(f, false);
  return {
    url: `/api/v1/campaigns/${other.id}/recipients`,
    payload: {
      lockNo: other.lockNo,
      contacts: [{ contactId: contactId!, accountId: "acc-northvale" }],
    },
    forbiddenRole: readerRole,
    ...(campaign ? {} : {}),
  };
};
DRIVERS["POST /api/v1/campaigns/:id/recipients/:recipientId/remove"] = async (f) => {
  const { campaign } = await seedCampaign(f);
  return {
    url: `/api/v1/campaigns/${campaign.id}/recipients/${campaign.recipients[0]!.id}/remove`,
    payload: {},
    forbiddenRole: readerRole,
  };
};
DRIVERS["POST /api/v1/campaigns/:id/evaluate"] = async (f) => ({
  url: `/api/v1/campaigns/${(await seedCampaign(f)).campaign.id}/evaluate`,
  payload: {},
  forbiddenRole: readerRole,
});
DRIVERS["POST /api/v1/campaigns/:id/submit"] = async (f) => ({
  url: `/api/v1/campaigns/${(await seedCampaign(f)).campaign.id}/submit`,
  payload: {},
  forbiddenRole: readerRole,
});
DRIVERS["POST /api/v1/campaigns/:id/approvals"] = async (f) => {
  const { campaign } = await seedCampaign(f);
  f.campaigns.campaigns.submit(actorAs(f, "gtm_operator"), campaign.id);
  return { url: `/api/v1/campaigns/${campaign.id}/approvals`, payload: { decision: "approve" } };
};
DRIVERS["POST /api/v1/campaigns/:id/send"] = async (f) => ({
  url: `/api/v1/campaigns/${(await seedApproved(f)).campaign.id}/send`,
  payload: {},
  forbiddenRole: readerRole,
});
DRIVERS["POST /api/v1/campaigns/:id/cancel"] = async (f) => ({
  url: `/api/v1/campaigns/${(await seedCampaign(f)).campaign.id}/cancel`,
  payload: { reason: "Superseded by another wave" },
  forbiddenRole: readerRole,
});
DRIVERS["PUT /api/v1/messages/:id/personalisation"] = async (f) => {
  const { campaign } = await seedCampaign(f);
  const m = f.campaigns.messages.list(actorAs(f, "administrator"), campaign.id)[0]!;
  return {
    url: `/api/v1/messages/${m.id}/personalisation`,
    payload: {
      personal: [
        {
          id: "p1",
          kind: "framing",
          text: "Integration leads often own this.",
          inputs: [{ kind: "role", ref: "integration_lead" }],
        },
      ],
    },
    forbiddenRole: readerRole,
  };
};
const IDENTITY = {
  fromName: "Netspective",
  sendingSubdomain: "mail.netspective.example",
  replyTo: "replies@netspective.example",
  postalAddress: "1 Example Street, Example City, EX 00000",
};
DRIVERS["PUT /api/v1/email/sender-identity"] = async () => ({
  url: "/api/v1/email/sender-identity",
  payload: IDENTITY,
});
DRIVERS["POST /api/v1/email/sender-identity/verify"] = async (f) => {
  f.campaigns.settings.saveIdentity(actorAs(f, "sales_service_lead"), IDENTITY);
  return { url: "/api/v1/email/sender-identity/verify", payload: {} };
};
DRIVERS["POST /api/v1/email/compliance-policies"] = async () => ({
  url: "/api/v1/email/compliance-policies",
  payload: {
    coveredJurisdictions: ["US", "CA"],
    rules: { maxLinks: 5 },
    rationale: "Add Canada after review (hypothesis).",
  },
});
DRIVERS["POST /api/v1/email/compliance-policies/:id/approve"] = async (f) => ({
  url: `/api/v1/email/compliance-policies/${
    f.campaigns.settings.proposePolicy(actorAs(f, "sales_service_lead"), {
      coveredJurisdictions: ["US", "CA"],
      rules: { maxLinks: 5 },
      rationale: "Add Canada after review (hypothesis).",
    }).id
  }/approve`,
  payload: {},
});

// Feature 010: webhook sources and SNS subscription decisions (administrators only).
DRIVERS["PUT /api/v1/webhook-sources/:key"] = async () => ({
  url: "/api/v1/webhook-sources/ses-events",
  payload: { windowSeconds: 1800 },
});
let snsSeq = 0;
DRIVERS["POST /api/v1/sns-subscriptions/:id/decision"] = async (f) => {
  const n = ++snsSeq;
  const at = new Date().toISOString();
  f.db.raw
    .prepare(
      `INSERT INTO webhook_event (id, source_id, delivery_id, received_at, verification, processing, raw_body, kind)
       VALUES (?, 'webhook-source-ses-events', ?, ?, 'verified', 'processed', '{}', 'SubscriptionConfirmation')`,
    )
    .run(`we-cov-${n}`, `sns-cov-${n}`, at);
  f.db.raw
    .prepare(
      `INSERT INTO sns_subscription (id, source_id, topic_arn, webhook_event_id, status)
       VALUES (?, 'webhook-source-ses-events', 'arn:aws:sns:us-east-1:000000000000:ses-events', ?, 'pending')`,
    )
    .run(`sub-cov-${n}`, `we-cov-${n}`);
  return {
    url: `/api/v1/sns-subscriptions/sub-cov-${n}/decision`,
    payload: { decision: "refuse" },
  };
};

// Feature 010: the reply inbox. A synthetic unmatched reply, stored as inbound processing would store it.
let replySeq = 0;
const seedReply = (f: IdentityFixture, review = false) => {
  const id = `reply-cov-${++replySeq}`;
  const at = f.clock.now.toISOString();
  f.db.raw
    .prepare(
      `INSERT INTO webhook_event (id, source_id, delivery_id, received_at, verification, processing, raw_body, kind)
       VALUES (?, 'webhook-source-ses-inbound', ?, ?, 'verified', 'processed', '{}', 'replied')`,
    )
    .run(`we-${id}`, `d-${id}`, at);
  f.db.raw
    .prepare(
      `INSERT INTO inbound_reply (id, webhook_event_id, match_method, from_address, from_hash, from_other_address,
         subject, new_text, full_text, attachments, auto_submitted, hold, unsubscribe_rule, unsubscribe_rule_version,
         received_at) VALUES (?,?, 'none', 'someone@elsewhere.example', 'hash-someone', 0, 'Re: hello',
         'Who owns this?', 'Who owns this?', 0, 0, 'none', 'not_matched', 'unsubscribe-rules-1', ?)`,
    )
    .run(id, `we-${id}`, at);
  if (review)
    f.db.raw
      .prepare("INSERT INTO optout_review (id, reply_id, status) VALUES (?,?, 'pending')")
      .run(`ov-${id}`, id);
  return id;
};
DRIVERS["POST /api/v1/replies/:id/read"] = async (f) => ({
  url: `/api/v1/replies/${seedReply(f)}/read`,
  forbiddenRole: "read_only_executive",
});
DRIVERS["POST /api/v1/replies/:id/analyses"] = async (f) => ({
  url: `/api/v1/replies/${seedReply(f)}/analyses`,
  payload: { category: "question" },
  forbiddenRole: "read_only_executive",
});
DRIVERS["POST /api/v1/replies/:id/optout-review"] = async (f) => ({
  url: `/api/v1/replies/${seedReply(f, true)}/optout-review`,
  payload: { decision: "confirm" },
  forbiddenRole: "read_only_executive",
  // The decision, and the opt-out it applies (a system event).
  successEvents: 2,
});
DRIVERS["POST /api/v1/reply-extracts/:id/decision"] = async (f) => {
  const replyId = seedReply(f);
  const at = f.clock.now.toISOString();
  f.db.raw
    .prepare(
      `INSERT INTO reply_analysis (id, reply_id, source, category, injection_suspected, set_by, created_at)
       VALUES (?,?, 'operator', 'interested', 0, 'operator-x', ?)`,
    )
    .run(`an-${replyId}`, replyId, at);
  f.db.raw
    .prepare(
      `INSERT INTO reply_extract (id, analysis_id, reply_id, kind, text, quote, status)
       VALUES (?,?,?, 'owner', 'Owner named', 'Who owns this?', 'suggested')`,
    )
    .run(`ex-${replyId}`, `an-${replyId}`, replyId);
  return {
    url: `/api/v1/reply-extracts/ex-${replyId}/decision`,
    payload: { decision: "reject", reason: "Not specific" },
    forbiddenRole: "read_only_executive",
  };
};
/** A campaign message sent now (a repeat campaign is approved at submit), once per fixture. */
const sentMessages = new WeakMap<IdentityFixture, string>();
const sentMessage = async (f: IdentityFixture): Promise<string> => {
  const known = sentMessages.get(f);
  if (known) return known;
  const { campaign } = await seedCampaign(f);
  const submitted = f.campaigns.campaigns.submit(actorAs(f, "gtm_operator"), campaign.id);
  if (submitted.state !== "approved") {
    f.campaigns.campaigns.decide(actorAs(f, "campaign_approver", "approver-seed-2"), campaign.id, {
      decision: "approve",
    });
  }
  f.campaigns.send.queue(actorAs(f, "gtm_operator"), campaign.id);
  f.campaigns.send.release();
  const ids = f.db.raw
    .prepare(
      `SELECT m.id FROM message m JOIN campaign_recipient r ON r.id = m.campaign_recipient_id
       WHERE r.campaign_id = ? AND m.state = 'queued'`,
    )
    .all(campaign.id) as { id: string }[];
  for (const { id } of ids) await f.campaigns.send.send(id);
  const sent = f.db.raw
    .prepare(
      `SELECT m.id FROM message m JOIN campaign_recipient r ON r.id = m.campaign_recipient_id
       WHERE r.campaign_id = ? AND m.state = 'sent' LIMIT 1`,
    )
    .get(campaign.id) as { id: string } | undefined;
  if (!sent) throw new Error("no sent message");
  sentMessages.set(f, sent.id);
  return sent.id;
};
/** A reply matched to a sent message and classified "interested", ready for a draft. */
const draftableReply = async (f: IdentityFixture): Promise<string> => {
  const messageId = await sentMessage(f);
  const m = f.db.raw
    .prepare(
      `SELECT r.account_id, r.contact_id FROM message m JOIN campaign_recipient r ON r.id = m.campaign_recipient_id
       WHERE m.id = ?`,
    )
    .get(messageId) as { account_id: string; contact_id: string };
  const id = seedReply(f);
  f.db.raw
    .prepare(
      "UPDATE inbound_reply SET message_id = ?, account_id = ?, contact_id = ?, match_method = 'manual', linked_by = 'seed' WHERE id = ?",
    )
    .run(messageId, m.account_id, m.contact_id, id);
  f.db.raw
    .prepare(
      `INSERT INTO reply_analysis (id, reply_id, source, category, injection_suspected, set_by, created_at)
       VALUES (?,?, 'operator', 'interested', 0, 'seed', ?)`,
    )
    .run(`an-d-${id}`, id, f.clock.now.toISOString());
  return id;
};
const HAND = [
  { id: "s1", kind: "substantive", text: "Rejection review is where sender onboarding slows." },
];
const replyDraftFor = async (f: IdentityFixture) =>
  f.replies.drafts.create(actorAs(f, "gtm_operator"), await draftableReply(f), {
    statements: HAND,
  });

DRIVERS["POST /api/v1/replies/:id/link"] = async (f) => ({
  url: `/api/v1/replies/${seedReply(f)}/link`,
  payload: { messageId: await sentMessage(f) },
  forbiddenRole: "read_only_executive",
});
DRIVERS["POST /api/v1/replies/:id/drafts"] = async (f) => ({
  url: `/api/v1/replies/${await draftableReply(f)}/drafts`,
  payload: { statements: HAND },
  forbiddenRole: "read_only_executive",
});
DRIVERS["PUT /api/v1/reply-drafts/:id"] = async (f) => {
  const d = await replyDraftFor(f);
  return {
    url: `/api/v1/reply-drafts/${d.id}`,
    payload: { statements: HAND, lockNo: d.lockNo },
    forbiddenRole: "read_only_executive",
  };
};
DRIVERS["POST /api/v1/reply-drafts/:id/approve"] = async (f) => ({
  url: `/api/v1/reply-drafts/${(await replyDraftFor(f)).id}/approve`,
  payload: { versionNo: 1 },
});
DRIVERS["POST /api/v1/reply-drafts/:id/send"] = async (f) => {
  const d = await replyDraftFor(f);
  f.replies.drafts.approve(actorAs(f, "campaign_approver"), d.id, { versionNo: 1 });
  return { url: `/api/v1/reply-drafts/${d.id}/send`, payload: {} };
};
DRIVERS["POST /api/v1/reply-drafts/:id/cancel"] = async (f) => ({
  url: `/api/v1/reply-drafts/${(await replyDraftFor(f)).id}/cancel`,
  payload: {},
  forbiddenRole: "read_only_executive",
});

// Feature 011: intent evaluations and decisions. An evaluation records the assessment and the proposed action
// (two success events); deciding records one.
let intentSeq = 0;
const intentAccount = (f: IdentityFixture) => {
  const id = `acc-intent-cov-${++intentSeq}`;
  const at = f.clock.now.toISOString();
  f.db.raw
    .prepare(
      "INSERT INTO account (id, name, name_normalised, created_at, updated_at) VALUES (?,?,?,?,?)",
    )
    .run(id, `Synthetic ${id}`, `synthetic ${id}`, at, at);
  return id;
};
DRIVERS["POST /api/v1/accounts/:id/intent/evaluations"] = async (f) => ({
  url: `/api/v1/accounts/${intentAccount(f)}/intent/evaluations`,
  payload: {},
  forbiddenRole: "read_only_executive",
  successEvents: 2,
});
DRIVERS["POST /api/v1/intent/evaluations"] = async (f) => {
  intentAccount(f);
  return { url: "/api/v1/intent/evaluations", payload: {} };
};
DRIVERS["POST /api/v1/next-best-actions/:id/decisions"] = async (f) => {
  const accountId = intentAccount(f);
  const r = await f.intent.evaluator.evaluate(accountId, {
    trigger: "request",
    actor: { userId: null, actorType: "system", correlationId: null },
    now: f.clock.now,
  });
  return {
    url: `/api/v1/next-best-actions/${r.actionId}/decisions`,
    payload: { decision: "reject", reasonCode: "not_a_fit" },
    forbiddenRole: "read_only_executive",
  };
};

// Feature 013: stakeholder roles and evidence, served for the operator interface (contacts.openapi.yaml).
const contactRelationship = (f: IdentityFixture) => {
  const raw = f.db.raw;
  raw
    .prepare(
      "INSERT OR IGNORE INTO account (id, name, name_normalised, created_at, updated_at) VALUES ('acc-contacts-cov','Coverage Health','coverage health','2026-01-01','2026-01-01')",
    )
    .run();
  raw
    .prepare(
      "INSERT OR IGNORE INTO contact (id, full_name, business_email, email_hash, created_at, updated_at) VALUES ('c-contacts-cov','Pat Example','pat@coverage.example','h-cov','2026-01-01','2026-01-01')",
    )
    .run();
  raw
    .prepare(
      "INSERT OR IGNORE INTO account_contact_relationship (id, account_id, contact_id, title_stated, started_at) VALUES ('r-contacts-cov','acc-contacts-cov','c-contacts-cov','Director','2026-01-01')",
    )
    .run();
};
DRIVERS["PUT /api/v1/relationships/:id/roles"] = async (f) => {
  contactRelationship(f);
  return {
    url: "/api/v1/relationships/r-contacts-cov/roles",
    payload: { roleInferred: "champion" },
    forbiddenRole: "read_only_executive",
  };
};
DRIVERS["POST /api/v1/evidence"] = async (f) => {
  contactRelationship(f);
  return {
    url: "/api/v1/evidence",
    payload: {
      accountId: "acc-contacts-cov",
      topic: "other",
      what: "Said onboarding is slow",
      whereRef: "call notes",
      observedAt: "2026-02-01T10:00:00.000Z",
      status: "observed",
    },
    forbiddenRole: "read_only_executive",
  };
};

// Feature 002 convergence (T090 to T097): contact import, relationship end, erasure, suppression lift, ICP
// assessments, definitions and the exclusion override.
DRIVERS["POST /api/v1/contacts/import"] = async () => ({
  // One rejected row: the run summary is the one audit event.
  url: "/api/v1/contacts/import",
  contentType: "text/csv",
  payload: "business_email,account,source,basis\nnot-an-email,,,\n",
  forbiddenRole: "read_only_executive",
});
DRIVERS["POST /api/v1/relationships/:id/end"] = async (f) => {
  contactRelationship(f);
  return {
    url: "/api/v1/relationships/r-contacts-cov/end",
    payload: { endedAt: "2026-06-01", reason: "Left the organisation" },
    forbiddenRole: "read_only_executive",
  };
};
DRIVERS["DELETE /api/v1/contacts/:id"] = async (f) => {
  f.db.raw
    .prepare(
      "INSERT INTO contact (id, full_name, business_email, email_hash, created_at, updated_at) VALUES ('c-erase-cov','Sam Example','sam@coverage.example','h-erase','2026-01-01','2026-01-01')",
    )
    .run();
  return { url: "/api/v1/contacts/c-erase-cov", payload: { reason: "Erasure request" } };
};
DRIVERS["POST /api/v1/suppressions/:id/lift"] = async (f) => {
  contactRelationship(f);
  f.db.raw
    .prepare(
      "INSERT INTO suppression_record (id, scope, contact_id, action, reason, recorded_by, recorded_at) VALUES ('sup-cov','contact','c-contacts-cov','add','Asked not to be contacted','system','2026-01-02')",
    )
    .run();
  return { url: "/api/v1/suppressions/sup-cov/lift", payload: { reason: "Recorded in error" } };
};
DRIVERS["POST /api/v1/icp-fit-assessments"] = async (f) => ({
  url: "/api/v1/icp-fit-assessments",
  payload: { accountId: makeAccount(f), icp: "icp1" },
  forbiddenRole: "read_only_executive",
});
DRIVERS["POST /api/v1/icps"] = async () => ({
  url: "/api/v1/icps",
  payload: { icp: "icp2", rules: DEFAULT_ICP_DEFINITIONS.icp2 },
});
DRIVERS["POST /api/v1/icps/:id/activate"] = async (f) => {
  f.db.raw
    .prepare(
      "INSERT INTO icp_definition (id, icp, version, state, rules, created_at) VALUES ('icp-cov','icp1',99,'draft',?,'2026-01-01')",
    )
    .run(JSON.stringify(DEFAULT_ICP_DEFINITIONS.icp1));
  return { url: "/api/v1/icps/icp-cov/activate" };
};
DRIVERS["PUT /api/v1/accounts/:id/exclusion-override"] = async (f) => {
  const id = makeAccount(f);
  f.db.raw
    .prepare(
      "INSERT INTO account_classification (id, account_id, org_type, recorded_at) VALUES (?,?,'biotech','2999-01-01T00:00:00.000Z')",
    )
    .run(`cls-ex-${id}`, id);
  return {
    url: `/api/v1/accounts/${id}/exclusion-override`,
    payload: { action: "grant", rationale: "Approved exception for coverage" },
  };
};

// Feature 012: the pipeline's manual writes. Each success writes one audit record; a refusal writes one.
let pipelineSeq = 0;
const pipelineAccount = (f: IdentityFixture) => {
  const id = `acc-pipeline-cov-${++pipelineSeq}`;
  const at = f.clock.now.toISOString();
  f.db.raw
    .prepare(
      "INSERT INTO account (id, name, name_normalised, created_at, updated_at) VALUES (?,?,?,?,?)",
    )
    .run(id, `Synthetic ${id}`, `synthetic ${id}`, at, at);
  return id;
};
const pipelineOpportunity = (f: IdentityFixture) => {
  const accountId = pipelineAccount(f);
  const id = `opp-cov-${pipelineSeq}`;
  const at = f.clock.now.toISOString();
  f.db.raw
    .prepare(
      `INSERT INTO opportunity (id, account_id, stage, state, flags_json, opened_by, created_at, updated_at)
       VALUES (?,?,'target_identified','open','[]','system',?,?)`,
    )
    .run(id, accountId, at, at);
  return { id, accountId };
};
DRIVERS["POST /api/v1/opportunities"] = async (f) => ({
  url: "/api/v1/opportunities",
  payload: { accountId: pipelineAccount(f), reasonCode: "new_interest" },
  forbiddenRole: "read_only_executive",
});
DRIVERS["POST /api/v1/opportunities/:id/stage"] = async (f) => ({
  url: `/api/v1/opportunities/${pipelineOpportunity(f).id}/stage`,
  payload: { to: "scoping", reasonCode: "progress" },
  forbiddenRole: "read_only_executive",
});
DRIVERS["POST /api/v1/opportunities/:id/value"] = async (f) => {
  const o = pipelineOpportunity(f);
  const at = f.clock.now.toISOString();
  f.db.raw
    .prepare(
      `INSERT INTO signal (id, account_id, type_key, taxonomy_version, source_id, source_ref, source_ref_normalised,
         observation, observed_at, collected_at, reliability, extraction_method, extraction_confidence,
         evidence_status, review_status, freshness_days, fresh_until, retention_policy, retain_until,
         sensitivity, content_fingerprint, created_by, created_by_type, created_at, updated_at)
       VALUES (?,?,'implementation_guide_change',1,'default-source-official_publication',?,?,
         'The buyer said sender onboarding takes weeks.',?,?,'high','manual','high','buyer_confirmed','pending',180,?,
         'business_record','2099-01-01T00:00:00.000Z','business_contact',?,'operator-1','human',?,?)`,
    )
    .run(
      "sig-cov-1",
      o.accountId,
      "ref-cov",
      "ref-cov",
      at,
      at,
      "2099-01-01T00:00:00.000Z",
      "fp-cov",
      at,
      at,
    );
  return {
    url: `/api/v1/opportunities/${o.id}/value`,
    payload: {
      amountMinor: 100,
      currency: "USD",
      evidence: { kind: "buyer_statement", id: "sig-cov-1" },
    },
    forbiddenRole: "read_only_executive",
  };
};

DRIVERS["POST /api/v1/opportunities/:id/outcomes"] = async (f) => {
  const o = pipelineOpportunity(f);
  const at = f.clock.now.toISOString();
  f.db.raw
    .prepare("UPDATE opportunity SET stage = 'lost', state = 'closed', closed_at = ? WHERE id = ?")
    .run(at, o.id);
  f.db.raw
    .prepare(
      `INSERT INTO outcome (id, opportunity_id, result, reason_code, hypotheses_json, recorded_by, recorded_at)
       VALUES (?,?,'lost','timing','[]','seed',?)`,
    )
    .run(`out-cov-${o.id}`, o.id, at);
  return {
    url: `/api/v1/opportunities/${o.id}/outcomes`,
    payload: { correctsId: `out-cov-${o.id}`, correctionReason: "The reason was wrong." },
    forbiddenRole: "read_only_executive",
  };
};
DRIVERS["POST /api/v1/opportunities/:id/feedback"] = async (f) => ({
  url: `/api/v1/opportunities/${pipelineOpportunity(f).id}/feedback`,
  payload: {
    subjectKind: "offer",
    subjectId: "offer-1",
    source: "internal_observation",
    summary: "The session ran over time.",
  },
  forbiddenRole: "read_only_executive",
});

DRIVERS["POST /api/v1/analytics/targets/:kpiKey"] = async () => ({
  url: "/api/v1/analytics/targets/offer1.booked_to_held",
  payload: { value: 75, status: "measured", source: "first cohort" },
  forbiddenRole: "read_only_executive",
});

DRIVERS["POST /api/v1/crm/pushes/:id/retry"] = async (f) => {
  const o = pipelineOpportunity(f);
  const at = f.clock.now.toISOString();
  f.db.raw
    .prepare(
      `INSERT INTO crm_push (id, opportunity_id, change_id, payload_json, state, attempts, last_error, next_attempt_at, created_at, updated_at)
       VALUES (?,?,?,'{}','failed',8,'crm_unavailable',?,?,?)`,
    )
    .run(`push-cov-${o.id}`, o.id, `change-cov-${o.id}`, at, at, at);
  return { url: `/api/v1/crm/pushes/push-cov-${o.id}/retry`, payload: {} };
};

// Feature 012: experiments. Each success writes one audit record; a refusal writes one.
let experimentSeq = 0;
const experimentActor = (f: IdentityFixture) => ({
  userId: "coverage-admin",
  actorType: "human" as const,
  correlationId: null,
  permissions: FOUNDATION_ROLE_PERMISSIONS.administrator,
  now: () => f.clock.now,
});
const experimentInput = (f: IdentityFixture) => {
  const seed = f.db.raw
    .prepare(
      "SELECT design_json, pass_bar_json FROM experiment WHERE key = 'offer1-two-week-validation'",
    )
    .get() as { design_json: string; pass_bar_json: string };
  return {
    key: `coverage-experiment-${++experimentSeq}`,
    name: "Coverage experiment",
    hypothesis: "A synthetic hypothesis.",
    design: JSON.parse(seed.design_json),
    passBar: (JSON.parse(seed.pass_bar_json) as { criteria: unknown[] }).criteria,
  };
};
const draftExperiment = (f: IdentityFixture) =>
  f.pipeline.experiments.create(experimentActor(f), experimentInput(f)).id;
DRIVERS["POST /api/v1/experiments"] = async (f) => ({
  url: "/api/v1/experiments",
  payload: experimentInput(f),
  forbiddenRole: "read_only_executive",
});
DRIVERS["POST /api/v1/experiments/:id/start"] = async (f) => ({
  url: `/api/v1/experiments/${draftExperiment(f)}/start`,
  payload: { startedOn: "2026-12-01" },
  forbiddenRole: "read_only_executive",
});
DRIVERS["POST /api/v1/experiments/:id/revisions"] = async (f) => ({
  url: `/api/v1/experiments/${draftExperiment(f)}/revisions`,
  payload: { endsOn: "2027-01-01" },
  forbiddenRole: "read_only_executive",
});
DRIVERS["POST /api/v1/experiments/:id/cohort"] = async (f) => ({
  url: `/api/v1/experiments/${draftExperiment(f)}/cohort`,
  payload: { add: [{ accountId: pipelineAccount(f) }] },
  forbiddenRole: "read_only_executive",
});
DRIVERS["POST /api/v1/experiments/:id/observations"] = async (f) => ({
  url: `/api/v1/experiments/${draftExperiment(f)}/observations`,
  payload: { kind: "note", text: "Called the account lead.", observedOn: "2026-12-02" },
  forbiddenRole: "read_only_executive",
});
DRIVERS["POST /api/v1/experiments/:id/decisions"] = async (f) => {
  const id = draftExperiment(f);
  f.pipeline.experiments.start(experimentActor(f), id, { startedOn: "2026-12-01" });
  return {
    url: `/api/v1/experiments/${id}/decisions`,
    payload: { decision: "fail", rationale: "Only four sessions were held." },
    forbiddenRole: "read_only_executive",
  };
};

const EXEMPT: Record<string, string> = {
  // Feature 002 FR-041: any signed-in person may record a suppression, so no role is refused; its success audit
  // record is asserted in contacts-import.int.test.ts.
  "POST /api/v1/suppressions": "any signed-in user may suppress (FR-041)",
  // Feature 012: needs only analytics.read, which every reader role holds, so no role is refused; its success audit
  // record is asserted in analytics-ingest.int.test.ts (V32).
  "POST /api/v1/analytics/refresh": "needs only the read right every reader holds",
  // Saving a copy of a report likewise needs only analytics.read; its success is asserted in analytics-reports.int.test.ts.
  "POST /api/v1/analytics/reports": "needs only the read right every reader holds",
  // Feature 009: runs the content checks and stores nothing, so it writes no success event; a refusal is audited.
  "POST /api/v1/content-checks": "stores nothing",
  // Feature 009: public, unauthenticated unsubscribe; each opt-out writes one `contact.opt_out` system audit
  // event (tests: campaigns-unsubscribe.int.test.ts, opt-out.int.test.ts) and a bad token changes nothing.
  "POST /api/v1/public/unsubscribe/:token": "public, unauthenticated; audited as contact.opt_out",
  // Reads and checks text, stores nothing and so writes no success audit event; a refusal is still audited.
  "POST /api/v1/claims/lint": "stores nothing",
  // The public form has no signed-in actor: each accepted submission writes one `offer_request.receive` audit
  // event (tests: public-download.int.test.ts), and a refusal is recorded by the PHI guard or not stored at all.
  "POST /api/v1/public/offers/:slug/requests":
    "public, unauthenticated; audited as offer_request.receive",
  // Feature 010 (research R-02): the public webhook intake has no signed-in actor. Every delivery, accepted or
  // refused, writes one `webhook.receive` system audit event (tests: webhooks-ingress.int.test.ts).
  "POST /api/v1/webhooks/:sourceKey": "public, signed by the provider; audited as webhook.receive",
};

const REQUIRED = [
  "id",
  "occurred_at",
  "actor_type",
  "action",
  "entity_type",
  "outcome",
  "correlation_id",
  "row_hash",
];

function stateChangingRoutes(f: IdentityFixture): string[] {
  return f.routes
    .filter((r) => !["GET", "HEAD", "OPTIONS"].includes(r.method))
    .map((r) => `${r.method} ${r.url}`);
}

describe("audit coverage of every state-changing route", () => {
  it("has a driver (or an explicit exemption) for every non-GET route", () => {
    const missing = stateChangingRoutes(fx).filter((r) => !(r in DRIVERS) && !(r in EXEMPT));
    expect(missing, `routes without audit coverage: ${missing.join(", ")}`).toEqual([]);
  });

  it("writes exactly one complete event per successful call, and one denied event per forbidden call", async () => {
    const admin = await fx.makeUser("admin@example.org", ["administrator"]);
    const operator = await fx.makeUser("operator@example.org", ["gtm_operator"]);
    const reader = await fx.makeUser("reader@example.org", ["read_only_executive"]);
    const method = (route: string) => route.split(" ")[0] as "POST" | "PUT" | "PATCH" | "DELETE";

    for (const route of stateChangingRoutes(fx).filter((r) => r in DRIVERS)) {
      const call = await DRIVERS[route]!(fx);

      // forbidden
      const deniedBefore = count("outcome = 'denied'");
      const total = count("1=1");
      const forbidden = await fx.app.inject({
        method: method(route),
        url: call.url,
        headers: {
          authorization: `Bearer ${call.forbiddenRole ? reader.token : operator.token}`,
          "idempotency-key": `deny-${route.length}-aaaa`,
          ...(call.contentType ? { "content-type": call.contentType } : {}),
        },
        payload: call.payload ?? {},
      });
      expect(forbidden.statusCode, route).toBe(403);
      expect(count("outcome = 'denied'") - deniedBefore, route).toBe(1);
      expect(count("1=1") - total, route).toBe(1);

      // successful
      const before = count("outcome = 'success'");
      const ok = await fx.app.inject({
        method: method(route),
        url: call.url,
        headers: {
          authorization: `Bearer ${admin.token}`,
          "idempotency-key": `ok-${route.length}-bbbbbb`,
          "x-correlation-id": "coverage-corr-01",
          ...(call.contentType ? { "content-type": call.contentType } : {}),
        },
        payload: call.payload ?? {},
      });
      expect([200, 201, 202, 204], `${route} ${ok.body}`).toContain(ok.statusCode);
      expect(count("outcome = 'success'") - before, route).toBe(call.successEvents ?? 1);
      const written = fx.db.raw
        .prepare("SELECT * FROM audit_event WHERE outcome = 'success' ORDER BY rowid DESC LIMIT ?")
        .all(call.successEvents ?? 1) as Record<string, unknown>[];
      for (const event of written) {
        for (const field of REQUIRED) expect(event[field], `${route} ${field}`).toBeTruthy();
      }
      // The caller's own event names them; a queued-job event written by the system may have no actor.
      expect(
        written.some((e) => e["actor_id"] === admin.id),
        route,
      ).toBe(true);
    }
  });

  function count(where: string): number {
    return (
      fx.db.raw.prepare(`SELECT count(*) c FROM audit_event WHERE ${where}`).get() as { c: number }
    ).c;
  }
});
