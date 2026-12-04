import { z } from "zod";
import { FIT_STATUSES, ICP_KEYS } from "../icp/types.js";
import { NBA_ACTIONS, REF_KINDS, REJECT_REASONS } from "./actions.js";
import { OFFER_1, OFFER_5, OFFER_6 } from "../routing/types.js";

// IntentState: the typed facts the pure rules read (research R-02). Identifiers, codes, counts and
// times only: no name, address, reply text or form text. Built by `apps/api/src/modules/intent/
// state-builder.ts` from the owning modules' public reads; the rules never reach into storage.

const id = z.string().min(1);
const iso = z.string().min(10);
export const RefSchema = z.object({ kind: z.enum(REF_KINDS), id }).strict();

export const IntentContactSchema = z
  .object({
    id,
    /** Not suppressed, not erased, and with consent or a permitted basis (feature 006 eligibility). */
    contactable: z.boolean(),
    /** Why not, when not contactable. */
    blockedBy: z.enum(["suppressed", "no_permission", "erased"]).nullable(),
    buyerRole: z.string().nullable(),
    /** An opt-out signal not yet applied (a reply unsubscribe request awaiting review). */
    pendingOptOut: z.boolean(),
  })
  .strict();

export const INTENT_OFFER_ACTIONS = ["invite_offer_1", "invite_offer_6", "offer_offer_5"] as const;
/** The offer each offer action invites to (catalogue keys seeded by feature 005). */
export const INTENT_STATE_OFFERS = [
  { action: "invite_offer_1", offerKey: OFFER_1 },
  { action: "invite_offer_6", offerKey: OFFER_6 },
  { action: "offer_offer_5", offerKey: OFFER_5 },
] as const;

export const IntentOfferSchema = z
  .object({
    action: z.enum(INTENT_OFFER_ACTIONS),
    offerKey: z.string().min(1),
    offerId: id.nullable(),
    /** The offer version is approved or available. */
    inForce: z.boolean(),
    capacity: z.enum(["room", "exhausted", "no_limit_set", "unknown"]),
    /** Feature 006's routing (same context and rule set) lists the offer as eligible. */
    routed: z.boolean(),
  })
  .strict();

export const IntentStateSchema = z
  .object({
    accountId: id,
    now: iso,
    icp: z
      .object({
        key: z.enum(ICP_KEYS).nullable(),
        fit: z.enum(FIT_STATUSES),
        /** ICP on hold (medtech). Not modelled by features 002/006 yet; false unless a fixture sets it. */
        onHold: z.boolean(),
        byIcp: z.partialRecord(z.enum(ICP_KEYS), z.enum(FIT_STATUSES)),
        refs: z.array(RefSchema),
      })
      .strict(),
    accountSuppressed: z.boolean(),
    problem: z
      .object({
        /** Buyer-confirmed pain: confirmed buyer statements, a validated hypothesis, a confirmed problem fact. */
        buyerConfirmed: z.array(RefSchema),
        buyerConfirmedNewestAt: iso.nullable(),
        /** Accepted hypotheses that feature 006 counts as supported. */
        supportedHypotheses: z.array(RefSchema),
        /** Approved, current signals. */
        currentApprovedSignals: z.array(RefSchema),
        /** Newest supporting evidence of any kind above. */
        newestSupportAt: iso.nullable(),
        category: z.string().nullable(),
      })
      .strict(),
    contradictions: z.array(RefSchema),
    contacts: z.array(IntentContactSchema),
    offers: z.array(IntentOfferSchema),
    qualification: z
      .object({
        id: id.nullable(),
        open: z.boolean(),
        sqlMet: z.boolean(),
        scopeRequested: z.boolean(),
        latestOutcome: z.enum(["qualified", "not_qualified", "defer"]).nullable(),
        refs: z.array(RefSchema),
      })
      .strict(),
    workshops: z
      .object({
        held: z.number().int().min(0),
        booked: z.number().int().min(0),
        refs: z.array(RefSchema),
      })
      .strict(),
    engagement: z
      .object({
        interestedReplyAt: iso.nullable(),
        lastEngagementAt: iso.nullable(),
        refs: z.array(RefSchema),
      })
      .strict(),
    /** The stakeholder role to find first when one is missing (economic buyer, owner, champion). */
    missingStakeholderRole: z.string().nullable(),
    rejections: z.array(
      z
        .object({
          action: z.enum(NBA_ACTIONS),
          rejectedAt: iso,
          inputsHash: z.string().min(1),
          reasonCode: z.enum(REJECT_REASONS),
        })
        .strict(),
    ),
    /** Hash of the inputs (references and their versions); a change re-opens a rejected action. */
    inputsHash: z.string().min(1),
  })
  .strict();

export type IntentState = z.infer<typeof IntentStateSchema>;
export type IntentContact = z.infer<typeof IntentContactSchema>;
export type IntentOffer = z.infer<typeof IntentOfferSchema>;

export const DAY_MS = 86_400_000;
/** Whole days from `from` to `to` (negative when `from` is later). */
export const daysBetween = (from: string, to: string): number =>
  (Date.parse(to) - Date.parse(from)) / DAY_MS;
