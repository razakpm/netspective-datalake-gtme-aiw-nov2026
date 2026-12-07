import type { Tx } from "@gtm/db";

// Read-only workshop facts for the pipeline and analytics modules (feature 012, research R-01, R-07, R-08).
// Identifiers, codes and times only. No permission check: the caller checks. `offerKey` is the offer's stable
// id (`offer-1`, `offer-6`): the offer's `key` column is a descriptive slug and is not used for analytics.

export interface WorkshopSource {
  id: string;
  accountId: string;
  contactId: string;
  offerId: string;
  offerKey: string;
  state: string;
  sessionDate: string | null;
  scheduledAt: string | null;
}
const COLUMNS = `w.id, w.account_id, w.contact_id, w.offer_id, w.offer_id AS offer_key, w.state, w.session_date, w.scheduled_at`;
type Row = {
  id: string;
  account_id: string;
  contact_id: string;
  offer_id: string;
  offer_key: string;
  state: string;
  session_date: string | null;
  scheduled_at: string | null;
};
const shape = (r: Row): WorkshopSource => ({
  id: r.id,
  accountId: r.account_id,
  contactId: r.contact_id,
  offerId: r.offer_id,
  offerKey: r.offer_key,
  state: r.state,
  sessionDate: r.session_date,
  scheduledAt: r.scheduled_at,
});

export function workshopSource(tx: Tx, id: string): WorkshopSource | null {
  const r = tx.prepare(`SELECT ${COLUMNS} FROM workshop w WHERE w.id = ?`).get(id) as
    Row | undefined;
  return r ? shape(r) : null;
}

/** An account's workshops, optionally for one offer key, oldest first. */
export function workshopsOfAccount(tx: Tx, accountId: string, offerKey?: string): WorkshopSource[] {
  return (
    tx
      .prepare(
        `SELECT ${COLUMNS} FROM workshop w
         WHERE w.account_id = ? AND (? IS NULL OR w.offer_id = ?) ORDER BY w.created_at, w.id`,
      )
      .all(accountId, offerKey ?? null, offerKey ?? null) as Row[]
  ).map(shape);
}

/** Workshops of an offer that were held (state held, findings recorded or closed) with a session date in a window. */
export function heldWorkshopsInWindow(
  tx: Tx,
  offerKey: string,
  fromDate: string,
  toDate: string,
): WorkshopSource[] {
  return (
    tx
      .prepare(
        `SELECT ${COLUMNS} FROM workshop w
         WHERE w.offer_id = ? AND w.state IN ('held','findings_recorded','closed')
           AND w.session_date >= ? AND w.session_date <= ? ORDER BY w.session_date, w.id`,
      )
      .all(offerKey, fromDate, toDate) as Row[]
  ).map(shape);
}

export interface DelaySourceFact {
  description: string;
  ownerClass: string | null;
  confirmation: string;
}

/**
 * The delay sources of the latest finalised Offer 1 findings of a workshop, or null when no finalised findings
 * exist. Each is a description, an owner class and a confirmation status, as the owning module recorded them.
 */
export function latestFinalisedDelaySources(tx: Tx, workshopId: string): DelaySourceFact[] | null {
  const r = tx
    .prepare(
      `SELECT content_json FROM workshop_finding
       WHERE workshop_id = ? AND kind = 'offer_1' AND state = 'finalised'
       ORDER BY version_no DESC LIMIT 1`,
    )
    .get(workshopId) as { content_json: string } | undefined;
  if (!r) return null;
  const content = JSON.parse(r.content_json) as {
    delaySources?: { description?: string; ownerClass?: string | null; confirmation?: string }[];
  };
  return (content.delaySources ?? []).map((d) => ({
    description: d.description ?? "",
    ownerClass: d.ownerClass ?? null,
    confirmation: d.confirmation ?? "",
  }));
}

/** Whether a workshop has finalised findings of any kind (an Offer 6 go/no-go counts). */
export function hasFinalisedFindings(tx: Tx, workshopId: string): boolean {
  return (
    tx
      .prepare(
        "SELECT 1 FROM workshop_finding WHERE workshop_id = ? AND state = 'finalised' LIMIT 1",
      )
      .get(workshopId) !== undefined
  );
}

/** Delivery effort recorded for a workshop (prep and session hours, people). */
export function deliveryEffortOf(
  tx: Tx,
  workshopId: string,
): { prepHours: number; sessionHours: number; people: number } | null {
  const r = tx
    .prepare(
      "SELECT prep_hours, session_hours, people FROM delivery_effort WHERE workshop_id = ? ORDER BY recorded_at DESC, rowid DESC LIMIT 1",
    )
    .get(workshopId) as { prep_hours: number; session_hours: number; people: number } | undefined;
  return r ? { prepHours: r.prep_hours, sessionHours: r.session_hours, people: r.people } : null;
}

/** Offer requests and the first time their workshop was booked, for the response-time KPI. */
export function requestToBookingTimes(
  tx: Tx,
  fromAt: string,
  toAt: string,
): { workshopId: string; accountId: string; requestedAt: string; bookedAt: string }[] {
  return (
    tx
      .prepare(
        `SELECT w.id, w.account_id, r.submitted_at, MIN(h.changed_at) AS booked_at
         FROM workshop w
         JOIN offer_request r ON r.id = w.request_id
         JOIN workshop_state_history h ON h.workshop_id = w.id AND h.to_state = 'booked'
         WHERE r.submitted_at >= ? AND r.submitted_at <= ?
         GROUP BY w.id ORDER BY r.submitted_at, w.id`,
      )
      .all(fromAt, toAt) as {
      id: string;
      account_id: string;
      submitted_at: string;
      booked_at: string;
    }[]
  ).map((r) => ({
    workshopId: r.id,
    accountId: r.account_id,
    requestedAt: r.submitted_at,
    bookedAt: r.booked_at,
  }));
}
