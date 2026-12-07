import type { Tx } from "@gtm/db";
import type {
  ExperimentSnapshot,
  SnapshotAccount,
  SnapshotContact,
  SnapshotSession,
} from "@gtm/domain";
import { accountFacts } from "../accounts/index.js";
import { messagesSentTo } from "../campaigns/index.js";
import { checkSuppression, contactById, latestBasis, optOutsOf } from "../contacts/index.js";
import {
  qualificationsOfAccount,
  scopeRequestsOfAccount,
  scopingCallsOfAccount,
} from "../qualification/index.js";
import { latestFinalisedDelaySources, workshopsOfAccount } from "../workshops/index.js";

// Builds the typed snapshot the pure counting reads (feature 012, task T029, research R-07), from the owning
// modules' public reads only. Identifiers, codes and times only. Contactability is computed now, never stored.

/** The Offer 1 workshop offer (its stable id). The seeded experiment validates this offer. */
export const OFFER_1 = "offer-1";

export type NotContactableReason = "suppressed" | "unsubscribed" | "no_permission" | "erased";
export interface Contactability {
  contactable: boolean;
  reason: NotContactableReason | null;
}

export function contactability(
  tx: Tx,
  accountId: string,
  contactId: string | null,
): Contactability {
  const no = (reason: NotContactableReason): Contactability => ({ contactable: false, reason });
  if (contactId === null) {
    return accountFacts(tx, accountId)?.suppressed
      ? no("suppressed")
      : { contactable: true, reason: null };
  }
  const contact = contactById(tx, contactId);
  if (!contact || contact.erasedAt !== null) return no("erased");
  if (optOutsOf(tx, contactId, contact.emailHash ?? null).length > 0) return no("unsubscribed");
  if (
    checkSuppression(tx, { contactId, emailHash: contact.emailHash ?? null }).suppressed ||
    accountFacts(tx, accountId)?.suppressed
  ) {
    return no("suppressed");
  }
  if (latestBasis(tx, contactId) === null) return no("no_permission");
  return { contactable: true, reason: null };
}

export interface CohortRef {
  accountId: string;
  contactId: string | null;
}
export interface ManualAttemptRow {
  id: string;
  accountId: string | null;
  contactId: string | null;
  observedOn: string;
}

/** The window of an experiment: empty (from after to) until it has a start date. */
export const windowOf = (startedOn: string | null, endsOn: string | null) => ({
  from: startedOn ?? "9999-12-31",
  to: endsOn ?? startedOn ?? "0000-01-01",
});

export function buildSnapshot(
  tx: Tx,
  input: {
    startedOn: string | null;
    endsOn: string | null;
    cohort: readonly CohortRef[];
    manualAttempts: readonly ManualAttemptRow[];
  },
): ExperimentSnapshot {
  const window = windowOf(input.startedOn, input.endsOn);
  const accountIds = [...new Set(input.cohort.map((m) => m.accountId))];
  const sessions: SnapshotSession[] = [];
  const accounts: SnapshotAccount[] = [];
  for (const accountId of accountIds) {
    for (const w of workshopsOfAccount(tx, accountId, OFFER_1)) {
      sessions.push({
        workshopId: w.id,
        accountId,
        state: w.state,
        sessionDate: w.sessionDate,
        delaySources: latestFinalisedDelaySources(tx, w.id),
      });
    }
    const qualifications = qualificationsOfAccount(tx, accountId);
    const latest = qualifications.at(-1);
    accounts.push({
      accountId,
      scopingDates: [
        ...scopingCallsOfAccount(tx, accountId).map((c) => c.calledOn),
        ...scopeRequestsOfAccount(tx, accountId).map((r) => r.createdAt.slice(0, 10)),
      ],
      fundingStatus: latest ? (latest.facts["funding_path"] ?? "none") : null,
    });
  }
  const contactIds = [...new Set(input.cohort.flatMap((m) => (m.contactId ? [m.contactId] : [])))];
  const sent = messagesSentTo(
    tx,
    contactIds,
    `${window.from}T00:00:00.000Z`,
    `${window.to}T23:59:59.999Z`,
  );
  const contacts: SnapshotContact[] = contactIds.map((contactId) => {
    const member = input.cohort.find((m) => m.contactId === contactId)!;
    return {
      contactId,
      accountId: member.accountId,
      contactable: contactability(tx, member.accountId, contactId).contactable,
      messagesSent: sent
        .filter((m) => m.contactId === contactId)
        .map((m) => ({ messageId: m.messageId, sentAt: m.sentAt })),
    };
  });
  return {
    window,
    sessions,
    accounts,
    contacts,
    manualAttempts: input.manualAttempts.map((a) => ({
      id: a.id,
      contactId: a.contactId,
      accountId: a.accountId,
      observedOn: a.observedOn,
    })),
  };
}
