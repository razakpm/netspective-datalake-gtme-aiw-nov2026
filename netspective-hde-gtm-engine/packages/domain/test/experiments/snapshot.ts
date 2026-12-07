import type { ExperimentSnapshot, SnapshotSession } from "../../src/experiments/index.js";

// Builders for the typed snapshot the pure counting reads (synthetic identifiers only).
export const window = { from: "2026-12-01", to: "2026-12-14" };
export const goodDelay = [
  {
    description: "Sender onboarding waits on a form",
    ownerClass: "operator",
    confirmation: "confirmed",
  },
];

export const session = (id: string, over: Partial<SnapshotSession> = {}): SnapshotSession => ({
  workshopId: `w-${id}`,
  accountId: `a-${id}`,
  state: "held",
  sessionDate: "2026-12-05",
  delaySources: goodDelay,
  ...over,
});

export const snapshot = (over: Partial<ExperimentSnapshot> = {}): ExperimentSnapshot => ({
  window,
  sessions: [],
  accounts: [],
  contacts: [],
  manualAttempts: [],
  ...over,
});

/** `n` held sessions with findings, each account with a qualification whose funding path is unknown. */
export const heldSessions = (n: number): ExperimentSnapshot =>
  snapshot({
    sessions: Array.from({ length: n }, (_, i) =>
      session(String(i + 1), { sessionDate: `2026-12-0${i + 2}` }),
    ),
    accounts: Array.from({ length: n }, (_, i) => ({
      accountId: `a-${i + 1}`,
      scopingDates: [],
      fundingStatus: "none",
    })),
  });
