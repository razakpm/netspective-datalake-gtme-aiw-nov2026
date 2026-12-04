// Matching a reply to the message it answers (feature 010, research R-08). Pure: lookups are passed in. By
// thread identifiers first; otherwise by the sender's address against the latest message sent to it within
// the window; otherwise unmatched. Nothing is matched from the reply's content.

export interface MatchLookups<M> {
  byThreadRef: (ref: string) => M | null;
  byAddressSince: (since: Date) => M | null;
}

export type MatchResult<M> =
  | { method: "thread"; message: M }
  | { method: "address"; message: M }
  | { method: "none"; message: null };

export function matchReply<M>(
  headers: { inReplyTo: string | null; references: readonly string[] },
  lookups: MatchLookups<M>,
  now: Date,
  windowDays: number,
): MatchResult<M> {
  for (const ref of [headers.inReplyTo, ...[...headers.references].reverse()]) {
    if (!ref) continue;
    const m = lookups.byThreadRef(ref);
    if (m) return { method: "thread", message: m };
  }
  const m = lookups.byAddressSince(new Date(now.getTime() - windowDays * 86_400_000));
  return m ? { method: "address", message: m } : { method: "none", message: null };
}
