// Counting the pass-bar criteria (FR-013, research R-07). Pure: it reads a typed snapshot that the `analytics`
// module builds from the owning modules' public reads, and returns counts with the record ids behind them. The
// counts are per held session (each Offer 1 workshop has one buyer contact; there are no per-participant findings).
// All thresholds are hypotheses; this file decides nothing about them.

export interface SnapshotSession {
  workshopId: string;
  accountId: string;
  /** The workshop's state: held, findings_recorded and closed count; anything else does not. */
  state: string;
  /** `YYYY-MM-DD`, or null when not yet scheduled. */
  sessionDate: string | null;
  /** The latest finalised findings' delay sources, or null when no findings are finalised. */
  delaySources: { description: string; ownerClass: string | null; confirmation: string }[] | null;
}
export interface SnapshotAccount {
  accountId: string;
  /** Dates (`YYYY-MM-DD`) of scoping calls and scope requests. */
  scopingDates: string[];
  /** The funding-path fact: confirmed, hypothesised or none; null when the account has no qualification. */
  fundingStatus: string | null;
}
export interface SnapshotContact {
  contactId: string;
  accountId: string;
  /** Not suppressed, not unsubscribed and permitted now (computed at read time, never stored). */
  contactable: boolean;
  messagesSent: { messageId: string; sentAt: string }[];
}
export interface ManualAttempt {
  id: string;
  contactId: string | null;
  accountId: string | null;
  observedOn: string;
}
export interface ExperimentSnapshot {
  window: { from: string; to: string };
  sessions: SnapshotSession[];
  accounts: SnapshotAccount[];
  contacts: SnapshotContact[];
  manualAttempts: ManualAttempt[];
}

export interface CriterionCount {
  count: number;
  ids: string[];
  /** Records that are missing, so the criterion cannot be called (empty when none). */
  incompleteIds: string[];
}
export interface CriteriaCounts {
  sessionsHeld: { count: number; ids: string[] };
  /** Sessions booked toward the session target: booked or held, with a date in the window. */
  sessionsBooked: { count: number; ids: string[] };
  delayAndOwner: CriterionCount;
  agreeToScoping: { count: number; ids: string[] };
  fundingPath: CriterionCount;
  contactAttempts: { count: number; ids: string[]; excluded: number };
  /** Held-state sessions whose date is outside the window: shown, never counted. */
  outsideWindow: string[];
}

const HELD_STATES: ReadonlySet<string> = new Set(["held", "findings_recorded", "closed"]);
const BOOKED_STATES: ReadonlySet<string> = new Set(["booked", ...HELD_STATES]);
const FUNDED: ReadonlySet<string> = new Set(["confirmed", "hypothesised"]);

const within = (date: string, w: { from: string; to: string }) => date >= w.from && date <= w.to;

export function countCriteria(s: ExperimentSnapshot): CriteriaCounts {
  const heldState = s.sessions.filter((x) => HELD_STATES.has(x.state));
  const outsideWindow = heldState
    .filter((x) => x.sessionDate === null || !within(x.sessionDate, s.window))
    .map((x) => x.workshopId);
  const held = heldState.filter((x) => x.sessionDate !== null && within(x.sessionDate, s.window));

  const booked = s.sessions.filter(
    (x) => BOOKED_STATES.has(x.state) && x.sessionDate !== null && within(x.sessionDate, s.window),
  );
  const delay = held.filter(
    (x) =>
      x.delaySources !== null &&
      x.delaySources.some(
        (d) =>
          d.description.trim().length > 0 &&
          d.ownerClass !== null &&
          d.confirmation === "confirmed",
      ),
  );
  const missingFindings = held.filter((x) => x.delaySources === null);

  // The earliest held session of each account in the window.
  const firstHeld = new Map<string, string>();
  for (const x of held) {
    const prior = firstHeld.get(x.accountId);
    if (prior === undefined || (x.sessionDate as string) < prior)
      firstHeld.set(x.accountId, x.sessionDate as string);
  }
  const agreed = s.accounts
    .filter((a) => {
      const from = firstHeld.get(a.accountId);
      return from !== undefined && a.scopingDates.some((d) => d >= from && d <= s.window.to);
    })
    .map((a) => a.accountId);

  const funded = s.accounts
    .filter((a) => a.fundingStatus !== null && FUNDED.has(a.fundingStatus))
    .map((a) => a.accountId);
  const noQualification = s.accounts
    .filter((a) => firstHeld.has(a.accountId) && a.fundingStatus === null)
    .map((a) => a.accountId);

  const contactable = new Set(s.contacts.filter((c) => c.contactable).map((c) => c.contactId));
  const known = new Set(s.contacts.map((c) => c.contactId));
  const attempts: string[] = [];
  let excluded = 0;
  for (const c of s.contacts) {
    for (const m of c.messagesSent) {
      if (!within(m.sentAt.slice(0, 10), s.window)) continue;
      if (c.contactable) attempts.push(m.messageId);
      else excluded += 1;
    }
  }
  for (const m of s.manualAttempts) {
    if (!within(m.observedOn, s.window)) continue;
    // A manual attempt that names a contact is excluded when that contact cannot be contacted now.
    if (m.contactId !== null && known.has(m.contactId) && !contactable.has(m.contactId))
      excluded += 1;
    else attempts.push(m.id);
  }
  // Order: messages first, then manual attempts, each by the order they were given.
  return {
    sessionsHeld: { count: held.length, ids: held.map((x) => x.workshopId) },
    sessionsBooked: { count: booked.length, ids: booked.map((x) => x.workshopId) },
    delayAndOwner: {
      count: delay.length,
      ids: delay.map((x) => x.workshopId),
      incompleteIds: missingFindings.map((x) => x.workshopId),
    },
    agreeToScoping: { count: agreed.length, ids: agreed },
    fundingPath: { count: funded.length, ids: funded, incompleteIds: noQualification },
    contactAttempts: { count: attempts.length, ids: attempts, excluded },
    outsideWindow,
  };
}
