import { createHash } from "node:crypto";
import type { IntentAssessmentOutput, IntentModelInput } from "@gtm/ai-contracts";
import type { SqliteDatabase, Tx } from "@gtm/db";
import {
  evaluate,
  hasCommunicationPermission,
  INTENT_DIMENSIONS,
  INTENT_STATE_OFFERS,
  IntentStateSchema,
  isSupported,
  type BuyingStage,
  type ConfidenceBand,
  type DimensionStatus,
  type IntentContact,
  type IntentDimension,
  type IntentOffer,
  type IntentState,
  type NbaAction,
  type Ref,
  type RejectReason,
  type RoutingBand,
} from "@gtm/domain";
import { getAccount } from "../accounts/index.js";
import {
  checkSuppression,
  contactById,
  contactsOfAccount,
  latestBasis,
} from "../contacts/index.js";
import { accountEngagementFacts } from "../engagement/index.js";
import { hypothesisTexts, type HypothesisService } from "../hypotheses/index.js";
import { currentFit, latestFitAssessments } from "../icp/index.js";
import type { ConsentReader, RoutingContextBuilder, RuleSetService } from "../offers/index.js";
import { accountQualification } from "../qualification/index.js";
import { accountSignalFacts, openContradictions } from "../signals/index.js";
import { accountWorkshops } from "../workshops/index.js";

// The state builder (feature 011, research R-01, R-02; spec FR-001 to FR-003). It reads the records other
// features own, through their public indexes only, into the typed `IntentState` the pure rules read, the
// 18-dimension assessment (each dimension citing its records and copying their evidence status; nothing is
// upgraded), and the evidence records the assistant may cite. Call it outside a transaction: the routing
// context and the hypothesis facts open their own.

export interface StateBuilderDeps {
  db: SqliteDatabase;
  routing: Pick<RoutingContextBuilder, "build">;
  ruleSets: Pick<RuleSetService, "active">;
  supportedMinBand: RoutingBand;
  hypotheses: Pick<HypothesisService, "routingFacts">;
  consent: ConsentReader;
}

export interface EvidenceRecord {
  kind: Ref["kind"];
  id: string;
  text: string;
}

export interface BuiltState {
  state: IntentState;
  /** The dimensions except the three the rules compute (stage, confidence, rationale). */
  dimensions: Omit<Record<IntentDimension, Dimension>, "buying_stage" | "confidence" | "rationale">;
  evidence: EvidenceRecord[];
  accountName: string;
}

interface Dimension {
  value: string;
  status: DimensionStatus;
  refs: Ref[];
}

const HELD = new Set(["held", "findings_recorded", "closed"]);
const STAKEHOLDER_ORDER = ["economic_buyer", "owner", "champion"] as const;

const ref = (kind: Ref["kind"], id: string): Ref => ({ kind, id });
const clip = (text: string, max: number) =>
  text.length <= max ? text : `${text.slice(0, max - 1)}…`;
const newest = (dates: (string | null | undefined)[]): string | null =>
  dates
    .filter((d): d is string => typeof d === "string")
    .sort()
    .at(-1) ?? null;

/** A fact status from feature 008 mapped to an evidence status; nothing is upgraded. */
function factStatus(status: string | undefined): DimensionStatus {
  if (status === "confirmed") return "buyer_confirmed";
  if (status === "hypothesised") return "unverified_assumption";
  return "unknown";
}

export class IntentStateBuilder {
  constructor(private readonly d: StateBuilderDeps) {}

  build(accountId: string, now: Date): BuiltState {
    const tx: Tx = this.d.db.raw;
    const account = getAccount(tx, accountId);
    if (!account) throw new Error("account_not_found");
    const at = now.toISOString();

    // ICP fit (feature 002/006).
    const fit = currentFit(tx, accountId);
    const fitRefs = latestFitAssessments(tx, accountId).map((a) => ref("icp_assessment", a.id));

    // Signals (feature 003): approved and current support; buyer-confirmed statements; contradictions.
    const signals = accountSignalFacts(tx, accountId);
    const usable = signals.filter((s) => s.reviewStatus !== "rejected");
    const approvedCurrent = usable.filter(
      (s) =>
        s.reviewStatus === "approved" &&
        s.freshnessState === "fresh" &&
        s.evidenceStatus !== "contradictory" &&
        s.evidenceStatus !== "buyer_confirmed",
    );
    const buyerSignals = usable.filter((s) => s.evidenceStatus === "buyer_confirmed");
    const contradictionIds = new Set<string>();
    for (const c of openContradictions(tx, accountId))
      for (const id of c.signalIds) contradictionIds.add(id);
    for (const s of usable) {
      if (s.reviewStatus === "contradictory" || s.evidenceStatus === "contradictory")
        contradictionIds.add(s.id);
    }

    // Hypotheses (feature 004), with feature 006's definition of supported.
    const hypotheses = this.d.hypotheses.routingFacts(accountId, now);
    const supported = hypotheses.filter((h) =>
      isSupported(h, { supportedMinBand: this.d.supportedMinBand }),
    );
    const validated = hypotheses.filter((h) => h.effectiveStatus === "validated");
    const weakening = hypotheses.filter((h) => h.effectiveStatus === "weakening");
    const hypothesisInfo = new Map(
      hypothesisTexts(
        tx,
        hypotheses.map((h) => h.id),
      ).map((h) => [h.id, h]),
    );

    // Qualification (feature 008): the latest one for the account.
    const q = accountQualification(tx, accountId);
    const fact = (dimension: string) => q?.facts.find((f) => f.dimension === dimension);
    const problemFact = fact("problem");

    // Workshops (feature 007) and engagement (feature 010).
    const workshops = accountWorkshops(tx, accountId);
    const held = workshops.filter((w) => HELD.has(w.state));
    const booked = workshops.filter((w) => w.state === "booked");
    const engagement = accountEngagementFacts(tx, accountId);
    const pending = new Set(engagement.pendingOptOutContactIds);

    // Contacts (feature 002/006 eligibility): suppression, consent or a permitted basis, erasure.
    const contacts: IntentContact[] = contactsOfAccount(tx, accountId).map((c) => {
      const row = contactById(tx, c.contactId);
      const erased = !row || row.erasedAt !== null;
      const suppressed =
        !erased &&
        checkSuppression(tx, { contactId: c.contactId, emailHash: row.emailHash }).suppressed;
      const permitted =
        !erased &&
        hasCommunicationPermission({
          consent: this.d.consent.latest({ contactId: c.contactId, emailHash: row.emailHash }),
          permittedBasis: latestBasis(tx, c.contactId) !== null,
        });
      const blockedBy: IntentContact["blockedBy"] = erased
        ? "erased"
        : suppressed
          ? "suppressed"
          : permitted
            ? null
            : "no_permission";
      return {
        id: c.contactId,
        contactable: blockedBy === null,
        blockedBy,
        buyerRole: c.role,
        pendingOptOut: pending.has(c.contactId),
      };
    });
    const accountSuppressed = checkSuppression(tx, { accountId }).suppressed;

    // Offers through feature 006's routing (same context, same rule set) and feature 005's capacity.
    const primary =
      contacts.find((c) => c.contactable && c.buyerRole !== null) ??
      contacts.find((c) => c.contactable);
    const rules = this.d.ruleSets.active();
    const built = this.d.routing.build({
      accountId,
      contactId: primary?.id ?? null,
      trigger: "operator",
      rules: rules.rules,
      now,
    });
    const routed = new Set(
      evaluate(built.context, rules.rules, rules.version, {
        supportedMinBand: this.d.supportedMinBand,
      }).eligible.map((e) => e.offerKey),
    );
    const offers: IntentOffer[] = INTENT_STATE_OFFERS.map(({ action, offerKey }) => {
      const o = built.context.offers.find((x) => x.key === offerKey);
      return {
        action,
        offerKey,
        offerId: o?.id ?? null,
        inForce: o?.available ?? false,
        capacity: o?.capacity ?? "unknown",
        routed: routed.has(offerKey),
      };
    });

    // Rejections (this module's own records), with the inputs hash at the time.
    const rejections = (
      tx
        .prepare(
          `SELECT n.action, d.decided_at, d.reason_code, a.inputs_hash FROM nba_decision d
           JOIN next_best_action n ON n.id = d.action_id JOIN intent_assessment a ON a.id = n.assessment_id
           WHERE n.account_id = ? AND d.decision = 'reject' ORDER BY d.decided_at`,
        )
        .all(accountId) as {
        action: NbaAction;
        decided_at: string;
        reason_code: RejectReason;
        inputs_hash: string;
      }[]
    ).map((r) => ({
      action: r.action,
      rejectedAt: r.decided_at,
      inputsHash: r.inputs_hash,
      reasonCode: r.reason_code,
    }));

    const buyerConfirmed: Ref[] = [
      ...buyerSignals.map((s) => ref("signal", s.id)),
      ...validated.map((h) => ref("hypothesis", h.id)),
      ...(problemFact?.status === "confirmed" ? [ref("qualification_fact", problemFact.id)] : []),
    ];
    const buyerConfirmedNewestAt = newest([
      ...buyerSignals.map((s) => s.observedAt),
      ...validated.map((h) => hypothesisInfo.get(h.id)?.updatedAt),
      problemFact?.status === "confirmed" ? problemFact.updatedAt : null,
    ]);
    const supportedRefs = supported.map((h) => ref("hypothesis", h.id));
    const signalRefs = approvedCurrent.map((s) => ref("signal", s.id));
    const missingRole = STAKEHOLDER_ORDER.find((d) => fact(d)?.status !== "confirmed") ?? null;
    const category =
      hypothesisInfo.get(validated[0]?.id ?? supported[0]?.id ?? hypotheses[0]?.id ?? "")
        ?.category ?? null;
    const qRefs: Ref[] = q
      ? [
          ...(q.evaluationId ? [ref("evaluation", q.evaluationId)] : []),
          ...q.facts
            .filter((f) => f.status === "confirmed")
            .map((f) => ref("qualification_fact", f.id)),
        ]
      : [];
    const engagementRefs = engagement.events.slice(0, 5).map((e) => ref("engagement_event", e.id));

    const stateNoHash = {
      accountId,
      now: at,
      icp: { key: fit.icp, fit: fit.fit, onHold: false, byIcp: fit.byIcp, refs: fitRefs },
      accountSuppressed,
      problem: {
        buyerConfirmed,
        buyerConfirmedNewestAt,
        supportedHypotheses: supportedRefs,
        currentApprovedSignals: signalRefs,
        newestSupportAt: newest([
          buyerConfirmedNewestAt,
          ...approvedCurrent.map((s) => s.observedAt),
        ]),
        category,
      },
      contradictions: [
        ...[...contradictionIds].sort().map((id) => ref("signal", id)),
        ...weakening.map((h) => ref("hypothesis", h.id)),
      ],
      contacts,
      offers,
      qualification: {
        id: q?.id ?? null,
        open: q?.open ?? false,
        sqlMet: q?.sqlMet ?? false,
        scopeRequested: q?.scopeRequested ?? false,
        latestOutcome: q?.latestOutcome ?? null,
        refs: qRefs,
      },
      workshops: {
        held: held.length,
        booked: booked.length,
        refs: [...held, ...booked].map((w) => ref("workshop", w.id)),
      },
      engagement: {
        interestedReplyAt: engagement.interestedReplyAt,
        lastEngagementAt: engagement.events[0]?.occurredAt ?? null,
        refs: engagementRefs,
      },
      missingStakeholderRole: missingRole,
      rejections,
    };
    const inputsHash = hashInputs({
      ...stateNoHash,
      now: undefined,
      rejections: undefined,
      engagement: { ...stateNoHash.engagement, lastEngagementAt: undefined },
      qFacts: q?.facts.map((f) => `${f.id}:${f.status}`),
      signalStates: usable.map(
        (s) => `${s.id}:${s.reviewStatus}:${s.freshnessState}:${s.evidenceStatus}`,
      ),
      hypothesisStates: hypotheses.map(
        (h) => `${h.id}:${h.effectiveStatus}:${h.currentSupportingSignals}`,
      ),
      workshopStates: workshops.map((w) => `${w.id}:${w.state}`),
    });
    const state = IntentStateSchema.parse({ ...stateNoHash, inputsHash });

    // The assessment dimensions (FR-001, FR-002): value, the owning record's status, references.
    const qDim = (dimension: string): Dimension => {
      const f = fact(dimension);
      return f
        ? { value: f.status, status: factStatus(f.status), refs: [ref("qualification_fact", f.id)] }
        : { value: "unknown", status: "unknown", refs: [] };
    };
    const capabilities = [...new Set(supported.flatMap((h) => h.capabilities))];
    const firstParty = engagement.events.filter((e) => e.category === "first_party_digital");
    const supportingAll = [
      ...buyerConfirmed,
      ...supportedRefs,
      ...signalRefs,
      ...qRefs,
      ...state.workshops.refs,
    ];
    const dimensions: BuiltState["dimensions"] = {
      icp_fit: {
        value: fit.icp ? `${fit.fit} (${fit.icp})` : fit.fit,
        status: fit.fit === "unknown" ? "unknown" : "derived_interpretation",
        refs: fitRefs,
      },
      problem_category: category
        ? {
            value: category,
            status: validated.length ? "buyer_confirmed" : "derived_interpretation",
            refs: [...validated, ...supported].slice(0, 5).map((h) => ref("hypothesis", h.id)),
          }
        : { value: "unknown", status: "unknown", refs: [] },
      external_evidence: signalRefs.length
        ? {
            value: `${signalRefs.length} approved current signals`,
            status: "observed",
            refs: signalRefs.slice(0, 20),
          }
        : { value: "none", status: "unknown", refs: [] },
      // Engagement is first-party digital behaviour, never pain or intent (FR-003).
      first_party_engagement: firstParty.length
        ? {
            value: clip(
              `${firstParty.length} events: ${[...new Set(firstParty.map((e) => e.kind))].join(", ")}`,
              200,
            ),
            status: "observed",
            refs: firstParty.slice(0, 10).map((e) => ref("engagement_event", e.id)),
          }
        : { value: "none", status: "unknown", refs: [] },
      buyer_confirmed_pain: buyerConfirmed.length
        ? { value: "confirmed", status: "buyer_confirmed", refs: buyerConfirmed }
        : { value: "none", status: "unknown", refs: [] },
      owner: qDim("owner"),
      champion: qDim("champion"),
      // Economic buyer and funding come only from confirmed qualification facts (FR-003).
      economic_buyer: qDim("economic_buyer"),
      urgency: qDim("urgency"),
      funding: qDim("funding_path"),
      capability: capabilities.length
        ? {
            value: clip(capabilities.join(", "), 200),
            status: "derived_interpretation",
            refs: supportedRefs,
          }
        : { value: "unknown", status: "unknown", refs: [] },
      offer_fit: offers.some((o) => o.routed)
        ? {
            value: offers
              .filter((o) => o.routed)
              .map((o) => o.offerKey)
              .join(", "),
            status: "derived_interpretation",
            refs: offers.filter((o) => o.routed && o.offerId).map((o) => ref("offer", o.offerId!)),
          }
        : { value: "none", status: "unknown", refs: [] },
      delivery_capacity: {
        value: offers.map((o) => `${o.offerKey}: ${o.capacity}`).join("; "),
        status: offers.some((o) => o.capacity !== "unknown") ? "observed" : "unknown",
        refs: offers.filter((o) => o.offerId).map((o) => ref("capacity", o.offerId!)),
      },
      supporting_evidence: supportingAll.length
        ? {
            value: `${supportingAll.length} records`,
            status: buyerConfirmed.length ? "buyer_confirmed" : "observed",
            refs: supportingAll.slice(0, 50),
          }
        : { value: "none", status: "unknown", refs: [] },
      contradictory_evidence: state.contradictions.length
        ? {
            value: `${state.contradictions.length} records`,
            status: "contradictory",
            refs: state.contradictions,
          }
        : { value: "none", status: "unknown", refs: [] },
    };

    // Evidence the assistant may cite: approved wording only, never a reply, form text or an address.
    const evidence: EvidenceRecord[] = [
      { kind: "account", id: accountId, text: "The account record." },
      ...fitRefs.map((r) => ({
        kind: r.kind,
        id: r.id,
        text: `ICP fit ${fit.fit}${fit.icp ? ` (${fit.icp})` : ""}.`,
      })),
      ...[...approvedCurrent, ...buyerSignals].map((s) => ({
        kind: "signal" as const,
        id: s.id,
        text: clip(`${s.typeKey} (${s.evidenceStatus}): ${s.observation}`, 1000),
      })),
      ...[...validated, ...supported, ...weakening].map((h) => ({
        kind: "hypothesis" as const,
        id: h.id,
        text: clip(
          `${h.effectiveStatus ?? "proposed"}: ${hypothesisInfo.get(h.id)?.statement ?? h.category}`,
          1000,
        ),
      })),
      ...(q?.facts ?? []).map((f) => ({
        kind: "qualification_fact" as const,
        id: f.id,
        text: `${f.dimension}: ${f.status}.`,
      })),
      ...(q?.evaluationId
        ? [
            {
              kind: "evaluation" as const,
              id: q.evaluationId,
              text: `SQL rule ${q.sqlMet ? "met" : "not met"}.`,
            },
          ]
        : []),
      ...workshops.map((w) => ({
        kind: "workshop" as const,
        id: w.id,
        text: `Workshop ${w.state}.`,
      })),
      ...offers
        .filter((o) => o.offerId)
        .map((o) => ({
          kind: "offer" as const,
          id: o.offerId!,
          text: `${o.offerKey}: capacity ${o.capacity}, ${o.inForce ? "in force" : "not in force"}.`,
        })),
      ...engagementRefs.map((r) => ({
        kind: r.kind,
        id: r.id,
        text: `Engagement: ${engagement.events.find((e) => e.id === r.id)?.kind ?? "event"}.`,
      })),
    ];
    const seen = new Set<string>();
    const unique = evidence.filter((e) => {
      const k = `${e.kind}:${e.id}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    return { state, dimensions, evidence: unique.slice(0, 60), accountName: account.name };
  }
}

/** The full 18-dimension assessment (validated by `IntentAssessmentSchema` before every write). */
export function assessmentOf(
  built: BuiltState,
  computed: { band: ConfidenceBand; stage: BuyingStage; rationale: string; rulesVersion: string },
): IntentAssessmentOutput {
  const dims: Record<string, Dimension> = { ...built.dimensions };
  dims["buying_stage"] = { value: computed.stage, status: "derived_interpretation", refs: [] };
  dims["confidence"] = { value: computed.band, status: "derived_interpretation", refs: [] };
  dims["rationale"] = {
    value: clip(computed.rationale, 200),
    status: "derived_interpretation",
    refs: [],
  };
  return {
    entityIds: { accountId: built.state.accountId },
    dimensions: Object.fromEntries(
      INTENT_DIMENSIONS.map((d) => [d, dims[d]!]),
    ) as IntentAssessmentOutput["dimensions"],
    confidence: computed.band,
    buyingStage: computed.stage,
    rationale: computed.rationale,
    rulesVersion: computed.rulesVersion,
  };
}

export type IntentEvidenceBlock = IntentModelInput["evidence"];

function hashInputs(value: unknown): string {
  return createHash("sha256").update(canonical(value)).digest("hex");
}

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}
