import { describe, expect, it } from "vitest";
import { CatalogueApiError } from "../src/lib/catalogue-http.js";
import { resolveEvidence, type Get } from "../src/lib/evidence-resolvers.js";

const ALL = [
  "signals.read",
  "accounts.read",
  "workshops.read",
  "claims.read",
  "replies.read",
  "qualification.read",
];

function fake(routes: Record<string, unknown>) {
  const calls: string[] = [];
  const get = (async (path: string) => {
    calls.push(path);
    const v = routes[path];
    if (v === undefined) throw new CatalogueApiError(404, []);
    if (v instanceof Error) throw v;
    return v;
  }) as Get;
  return { get, calls };
}

describe("resolveEvidence", () => {
  it("resolves a signal through getSignal", async () => {
    const { get, calls } = fake({
      "/signals/s1": {
        id: "s1",
        observation: "New IG release",
        evidenceStatus: "observed",
        source: { name: "IG site" },
        observedAt: "2026-11-01",
        reviewStatus: "approved",
      },
    });
    const r = await resolveEvidence({ kind: "signal", id: "s1" }, get, ALL);
    expect(calls).toEqual(["/signals/s1"]);
    expect(r).toMatchObject({
      state: "resolved",
      title: "New IG release",
      status: "observed",
      source: "IG site",
      date: "2026-11-01",
      href: "/signals",
    });
  });

  it("resolves a hypothesis", async () => {
    const { get } = fake({
      "/hypotheses/h1": {
        id: "h1",
        accountId: "acc-1",
        statement: "Onboarding is slow",
        status: "untested",
        acceptance: "accepted",
        confidenceBand: "medium",
        createdAt: "2026-11-02",
      },
    });
    const r = await resolveEvidence({ kind: "hypothesis", id: "h1" }, get, ALL);
    expect(r).toMatchObject({
      state: "resolved",
      title: "Onboarding is slow",
      status: "ai_hypothesis",
      href: "/accounts/acc-1/workspace",
    });
  });

  it("labels an analyst's accepted hypothesis by its stored origin, not as AI", async () => {
    const { get } = fake({
      "/hypotheses/h2": {
        id: "h2",
        accountId: "acc-1",
        origin: "analyst",
        statement: "S",
        status: "untested",
        acceptance: "accepted",
        createdAt: "2026-11-02",
      },
    });
    expect((await resolveEvidence({ kind: "hypothesis", id: "h2" }, get, ALL)).status).toBe(
      "unverified_assumption",
    );
  });

  it("resolves a workshop, a claim and a reply extract", async () => {
    const { get } = fake({
      "/workshops/w1": {
        id: "w1",
        offerKey: "offer-6",
        state: "held",
        scheduledAt: "2026-11-10T15:00:00Z",
        accountName: "Riverbend",
      },
      "/claims/k1": { id: "k1", text: "We map CCDA", status: "approved", draftedAt: "2026-10-01" },
      "/replies/r1": {
        id: "r1",
        extracts: [
          {
            id: "x1",
            kind: "buyer_statement",
            text: "Pilot failed on our data",
            status: "confirmed",
            decidedBy: "op-1",
            decidedAt: "2026-11-05",
          },
        ],
      },
    });
    expect(await resolveEvidence({ kind: "workshop", id: "w1" }, get, ALL)).toMatchObject({
      state: "resolved",
      href: "/workshops/w1",
    });
    expect(await resolveEvidence({ kind: "claim", id: "k1" }, get, ALL)).toMatchObject({
      state: "resolved",
      title: "We map CCDA",
      status: "approved",
    });
    expect(
      await resolveEvidence({ kind: "extract", id: "x1", context: { replyId: "r1" } }, get, ALL),
    ).toMatchObject({
      state: "resolved",
      title: "Pilot failed on our data",
      status: "buyer_confirmed",
      source: "Confirmed by op-1",
      date: "2026-11-05",
      href: "/replies/r1",
    });
  });

  it("resolves a qualification fact with its context", async () => {
    const { get } = fake({
      "/qualifications/q1": {
        id: "q1",
        facts: [
          {
            id: "f1",
            dimension: "pilot_owner",
            status: "confirmed",
            source: "Scoping call",
            occurredOn: "2026-11-12",
          },
        ],
      },
    });
    const r = await resolveEvidence(
      { kind: "qualification_fact", id: "f1", context: { qualificationId: "q1" } },
      get,
      ALL,
    );
    expect(r).toMatchObject({
      state: "resolved",
      title: "pilot owner",
      status: "buyer_confirmed",
      source: "Scoping call",
      href: "/qualifications/q1",
    });
  });

  it("returns unavailable for a purged or missing record", async () => {
    const { get } = fake({});
    expect(await resolveEvidence({ kind: "signal", id: "gone" }, get, ALL)).toMatchObject({
      state: "unavailable",
      title: "gone",
    });
  });

  it("returns unavailable when a fact is not in its qualification any more", async () => {
    const { get } = fake({ "/qualifications/q1": { id: "q1", facts: [] } });
    expect(
      (
        await resolveEvidence(
          { kind: "qualification_fact", id: "f9", context: { qualificationId: "q1" } },
          get,
          ALL,
        )
      ).state,
    ).toBe("unavailable");
  });

  it("returns error, not unavailable, when the read fails for another reason", async () => {
    const { get } = fake({ "/signals/s1": new CatalogueApiError(500, []) });
    expect((await resolveEvidence({ kind: "signal", id: "s1" }, get, ALL)).state).toBe("error");
  });

  it("shows kind and id for a kind with no resolver", async () => {
    const { get, calls } = fake({});
    expect(await resolveEvidence({ kind: "capacity", id: "cap-1" }, get, ALL)).toMatchObject({
      state: "no_resolver",
      title: "capacity cap-1",
    });
    expect(calls).toEqual([]);
  });

  it("links only to a screen the person may open", async () => {
    const { get } = fake({
      "/workshops/w1": { id: "w1", offerKey: "offer-1", state: "held", scheduledAt: null },
    });
    const r = await resolveEvidence({ kind: "workshop", id: "w1" }, get, ["signals.read"]);
    expect(r.state).toBe("resolved");
    expect(r.href).toBeUndefined();
  });
});
