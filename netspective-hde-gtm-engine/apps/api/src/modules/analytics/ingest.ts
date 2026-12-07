import type { SqliteDatabase, Tx } from "@gtm/db";
import { v7 as uuidv7 } from "uuid";
import { currentFit } from "../icp/index.js";
import {
  accountOfScopeRequest,
  qualificationSource,
  scopingCallsOfAccount,
} from "../qualification/index.js";
import { campaignOfMessage } from "../campaigns/index.js";
import { offerRequestSource } from "../engagement/index.js";
import { recommendationOffer } from "../offers/index.js";
import { outcomeSource } from "../opportunities/index.js";
import { latestFinalisedDelaySources, workshopSource } from "../workshops/index.js";
import type { FactKind } from "@gtm/domain";

// `analytics.ingest` (feature 012, FR-024, FR-030; research R-08): the fact ledger is built from the outbox with a
// cursor (no dispatcher runs in the process, ADR-023). One row per relevant event, with the event's time, the offer
// and codes only. Facts are unique on (source event, kind, subject), so replaying from the start rebuilds the ledger
// without double counting, and the first run is the go-live backfill. Events of `intent` are ignored except
// `nba.decided`.

export const ANALYTICS_INGEST_QUEUE = "analytics.ingest";
const BATCH = 200;
const EPOCH = "1970-01-01T00:00:00.000Z";

interface Fact {
  kind: FactKind;
  accountId: string;
  offerKey?: string | null;
  subjectId: string;
  contactId?: string | null;
  details?: Record<string, unknown>;
}
type Payload = Record<string, unknown>;
const str = (p: Payload, k: string): string | null =>
  typeof p[k] === "string" ? (p[k] as string) : null;

/** The offer id an NBA invitation action targets. */
const INVITE_OFFER: Record<string, string> = {
  invite_offer_1: "offer-1",
  invite_offer_6: "offer-6",
};

/** The facts one outbox event adds (empty for an event the ledger does not use). */
function factsFor(tx: Tx, type: string, p: Payload, eventId: string): Fact[] {
  const subject = (k: string) => str(p, k) ?? eventId;
  switch (type) {
    case "icp.fit_assessed": {
      const accountId = str(p, "account_id");
      return accountId
        ? [
            {
              kind: "icp_fit",
              accountId,
              subjectId: subject("assessment_id"),
              details: { icp: str(p, "icp"), status: str(p, "status") },
            },
          ]
        : [];
    }
    case "account.researched": {
      const accountId = str(p, "account_id");
      return accountId
        ? [{ kind: "account_researched", accountId, subjectId: subject("run_id") }]
        : [];
    }
    case "hypothesis.created": {
      const accountId = str(p, "account_id");
      return accountId
        ? [{ kind: "hypothesis_created", accountId, subjectId: subject("hypothesis_id") }]
        : [];
    }
    case "hypothesis.updated": {
      const accountId = str(p, "account_id");
      return accountId && p["change"] === "status" && p["status"] === "validated"
        ? [{ kind: "hypothesis_validated", accountId, subjectId: subject("hypothesis_id") }]
        : [];
    }
    case "message.sent": {
      const c = campaignOfMessage(tx, str(p, "message_id") ?? "");
      return c
        ? [
            {
              kind: "message_sent",
              accountId: c.accountId,
              offerKey: c.offerKey,
              contactId: c.contactId,
              subjectId: subject("message_id"),
            },
          ]
        : [];
    }
    case "message.replied": {
      const accountId = str(p, "account_id");
      return accountId
        ? [{ kind: "message_replied", accountId, subjectId: subject("reply_id") }]
        : [];
    }
    case "lead_magnet.downloaded": {
      const req = offerRequestSource(tx, str(p, "request_id") ?? "");
      return req?.accountId
        ? [
            {
              kind: "lead_magnet_downloaded",
              accountId: req.accountId,
              offerKey: req.offerId,
              subjectId: subject("download_id"),
            },
          ]
        : [];
    }
    case "offer.recommended": {
      const accountId = str(p, "account_id");
      const offerId = recommendationOffer(tx, str(p, "recommendation_id") ?? "");
      return accountId && p["outcome"] === "offer" && offerId
        ? [
            {
              kind: "offer_recommended",
              accountId,
              offerKey: offerId,
              subjectId: subject("recommendation_id"),
            },
          ]
        : [];
    }
    case "offer.requested": {
      // A download is also announced as a request of kind `download`: it is a download, never a session request.
      if (p["kind"] === "download") return [];
      const req = offerRequestSource(tx, str(p, "request_id") ?? "");
      return req?.accountId
        ? [
            {
              kind: "offer_requested",
              accountId: req.accountId,
              offerKey: str(p, "offer_id") ?? req.offerId,
              subjectId: subject("request_id"),
              details: { kind: str(p, "kind") },
            },
          ]
        : [];
    }
    case "workshop.booked":
    case "workshop.held":
    case "workshop.no_show": {
      const w = workshopSource(tx, str(p, "workshop_id") ?? "");
      if (!w) return [];
      const kind: FactKind =
        type === "workshop.booked"
          ? "workshop_booked"
          : type === "workshop.held"
            ? "workshop_held"
            : "workshop_no_show";
      return [
        {
          kind,
          accountId: w.accountId,
          offerKey: w.offerId,
          contactId: w.contactId,
          subjectId: w.id,
        },
      ];
    }
    case "workshop.findings_recorded": {
      const w = workshopSource(tx, str(p, "workshop_id") ?? "");
      if (!w) return [];
      const out: Fact[] = [
        { kind: "findings_recorded", accountId: w.accountId, offerKey: w.offerId, subjectId: w.id },
      ];
      const delays = w.offerId === "offer-1" ? latestFinalisedDelaySources(tx, w.id) : null;
      if (
        delays?.some(
          (d) =>
            d.description.trim() !== "" && d.ownerClass !== null && d.confirmation === "confirmed",
        )
      ) {
        out.push({
          kind: "findings_delay_owner",
          accountId: w.accountId,
          offerKey: w.offerId,
          subjectId: w.id,
        });
      }
      return out;
    }
    case "problem.validated":
    case "economic_buyer.identified":
    case "funding_path.confirmed": {
      const accountId = str(p, "account_id");
      const kind: FactKind =
        type === "problem.validated"
          ? "problem_validated"
          : type === "economic_buyer.identified"
            ? "economic_buyer_identified"
            : "funding_path_confirmed";
      return accountId
        ? [
            {
              kind,
              accountId,
              offerKey: str(p, "offer_id"),
              subjectId: subject("qualification_id"),
            },
          ]
        : [];
    }
    case "qualification.updated": {
      const q = qualificationSource(tx, str(p, "qualification_id") ?? "");
      return q && p["sql_met"] === true
        ? [{ kind: "sql_met", accountId: q.accountId, offerKey: q.offerId, subjectId: q.id }]
        : [];
    }
    case "scope.requested": {
      const accountId = accountOfScopeRequest(tx, str(p, "scope_request_id") ?? "");
      return accountId
        ? [
            {
              kind: "scope_requested",
              accountId,
              offerKey: str(p, "offer_id"),
              subjectId: subject("scope_request_id"),
            },
          ]
        : [];
    }
    case "scoping_call.recorded": {
      const accountId = str(p, "account_id");
      if (!accountId) return [];
      const q = qualificationSource(tx, str(p, "qualification_id") ?? "");
      const call = scopingCallsOfAccount(tx, accountId).find(
        (c) => c.id === str(p, "scoping_call_id"),
      );
      return [
        {
          kind: "scoping_call",
          accountId,
          offerKey: q?.offerId ?? null,
          subjectId: subject("scoping_call_id"),
          details: { called_on: call?.calledOn ?? null },
        },
      ];
    }
    case "proposal.sent": {
      const accountId = str(p, "account_id");
      return accountId
        ? [
            {
              kind: "proposal_sent",
              accountId,
              offerKey: str(p, "offer_key"),
              subjectId: subject("opportunity_id"),
            },
          ]
        : [];
    }
    case "opportunity.created": {
      const accountId = str(p, "account_id");
      if (!accountId) return [];
      const id = subject("opportunity_id");
      return [
        { kind: "opportunity_created", accountId, subjectId: id },
        {
          kind: "stage_changed",
          accountId,
          subjectId: id,
          details: { from_stage: null, to_stage: "target_identified", mode: "auto" },
        },
      ];
    }
    case "opportunity.stage_changed": {
      const accountId = str(p, "account_id");
      return accountId
        ? [
            {
              kind: "stage_changed",
              accountId,
              subjectId: subject("opportunity_id"),
              details: {
                from_stage: str(p, "from_stage"),
                to_stage: str(p, "to_stage"),
                mode: str(p, "mode"),
              },
            },
          ]
        : [];
    }
    case "outcome.recorded": {
      const accountId = str(p, "account_id");
      if (!accountId) return [];
      const o = outcomeSource(tx, str(p, "outcome_id") ?? "");
      const id = subject("outcome_id");
      const details = {
        result: str(p, "result"),
        reason_code: str(p, "reason_code"),
        opportunity_id: str(p, "opportunity_id"),
      };
      if (o?.isCorrection)
        return [
          { kind: "outcome_corrected", accountId, offerKey: o.offerKey, subjectId: id, details },
        ];
      const facts: Fact[] = [
        {
          kind: "outcome_recorded",
          accountId,
          offerKey: o?.offerKey ?? null,
          subjectId: id,
          details,
        },
      ];
      if (str(p, "result") === "won")
        facts.push({
          kind: "outcome_won",
          accountId,
          offerKey: o?.offerKey ?? null,
          subjectId: id,
          details,
        });
      return facts;
    }
    case "nba.decided": {
      const accountId = str(p, "account_id");
      if (!accountId) return [];
      const id = subject("action_id");
      const action = str(p, "action") ?? "";
      const out: Fact[] = [
        {
          kind: "nba_decided",
          accountId,
          subjectId: id,
          details: { decision: str(p, "decision"), action },
        },
      ];
      const invited = INVITE_OFFER[action];
      if (invited && p["decision"] === "accept")
        out.push({ kind: "invite_accepted", accountId, offerKey: invited, subjectId: id });
      return out;
    }
    default:
      return [];
  }
}

export const INGESTED_EVENT_TYPES: readonly string[] = [
  "icp.fit_assessed",
  "account.researched",
  "hypothesis.created",
  "hypothesis.updated",
  "message.sent",
  "message.replied",
  "lead_magnet.downloaded",
  "offer.recommended",
  "offer.requested",
  "workshop.booked",
  "workshop.held",
  "workshop.no_show",
  "workshop.findings_recorded",
  "problem.validated",
  "economic_buyer.identified",
  "funding_path.confirmed",
  "qualification.updated",
  "scope.requested",
  "scoping_call.recorded",
  "proposal.sent",
  "opportunity.created",
  "opportunity.stage_changed",
  "outcome.recorded",
  "nba.decided",
];

export class AnalyticsIngest {
  constructor(
    private readonly db: SqliteDatabase,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** The time the ledger was last brought up to date (the cursor's `updated_at`; the epoch before the first run). */
  computedAt(): string {
    return (
      (
        this.db.raw
          .prepare("SELECT updated_at FROM analytics_cursor WHERE name = 'outbox'")
          .get() as { updated_at: string } | undefined
      )?.updated_at ?? EPOCH
    );
  }

  /** Read the outbox since the cursor and append the facts. Returns the events read and the facts newly written. */
  run(): { read: number; ingested: number; computedAt: string } {
    let read = 0;
    let ingested = 0;
    const types = INGESTED_EVENT_TYPES.map(() => "?").join(",");
    for (;;) {
      const n = this.db.transaction((tx) => {
        const c = tx
          .prepare(
            "SELECT last_occurred_at, last_event_id FROM analytics_cursor WHERE name = 'outbox'",
          )
          .get() as { last_occurred_at: string; last_event_id: string } | undefined;
        const at = c?.last_occurred_at ?? EPOCH;
        const id = c?.last_event_id ?? "";
        const rows = tx
          .prepare(
            `SELECT id, type, occurred_at, payload FROM outbox_event
             WHERE (occurred_at > ? OR (occurred_at = ? AND id > ?)) AND type IN (${types})
             ORDER BY occurred_at, id LIMIT ${BATCH}`,
          )
          .all(at, at, id, ...INGESTED_EVENT_TYPES) as unknown as {
          id: string;
          type: string;
          occurred_at: string;
          payload: string;
        }[];
        const ingestedAt = this.now().toISOString();
        const insert = tx.prepare(
          `INSERT OR IGNORE INTO analytics_fact (id, kind, account_id, offer_key, subject_id, contact_id, occurred_at,
             source_event_id, details_json, ingested_at) VALUES (?,?,?,?,?,?,?,?,?,?)`,
        );
        for (const e of rows) {
          const payload = JSON.parse(e.payload) as Payload;
          for (const f of factsFor(tx, e.type, payload, e.id)) {
            const r = insert.run(
              uuidv7(),
              f.kind,
              f.accountId,
              f.offerKey ?? null,
              f.subjectId,
              f.contactId ?? null,
              e.occurred_at,
              e.id,
              JSON.stringify(f.details ?? {}),
              ingestedAt,
            );
            ingested += Number(r.changes);
          }
          if (e.type === "icp.fit_assessed")
            this.updateAccount(tx, str(payload, "account_id"), ingestedAt);
        }
        const last = rows.at(-1);
        tx.prepare(
          `UPDATE analytics_cursor SET last_occurred_at = ?, last_event_id = ?, updated_at = ? WHERE name = 'outbox'`,
        ).run(last?.occurred_at ?? at, last?.id ?? id, ingestedAt);
        return rows.length;
      });
      read += n;
      if (n < BATCH) break;
    }
    return { read, ingested, computedAt: this.computedAt() };
  }

  /** The account's current fit, for the ICP filter. */
  private updateAccount(tx: Tx, accountId: string | null, at: string): void {
    if (!accountId) return;
    const fit = currentFit(tx, accountId);
    tx.prepare(
      `INSERT INTO analytics_account (account_id, icp_key, fit_status, updated_at) VALUES (?,?,?,?)
       ON CONFLICT(account_id) DO UPDATE SET icp_key = excluded.icp_key, fit_status = excluded.fit_status, updated_at = excluded.updated_at`,
    ).run(accountId, fit.icp, fit.fit, at);
  }
}
