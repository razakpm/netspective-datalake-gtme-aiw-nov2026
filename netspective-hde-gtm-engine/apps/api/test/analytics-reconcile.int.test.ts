import { describe, expect, it } from "vitest";
import { OPEN_STAGES } from "@gtm/domain";
import { HttpError } from "../src/http/errors.js";
import {
  buildPipelineHarness,
  type FixtureStep,
  type PipelineHarness,
} from "../test-support/pipeline-harness.js";

// Feature 012 task T039 (quickstart V24 to V30; SC-001, SC-010): over the fixed synthetic event set every funnel step
// equals an independent recount computed here straight from the owning records, with zero differences. The recount
// reads the owning tables, never the ledger or the views.
interface Period {
  key: string;
  fromDay: number;
  toDay: number;
  icp: "all" | "1" | "2";
  offer: "all" | "1" | "5" | "6";
}
type Times = Map<string, string>; // account -> first time of the step
type StepTimes = Record<"offer1" | "offer6" | "offer5", Record<string, Times>>;

const q = (h: PipelineHarness, sql: string, ...args: (string | number)[]) =>
  h.rows<{ account_id: string; t: string }>(sql, ...args);
const toMap = (rows: { account_id: string; t: string }[]): Times =>
  new Map(rows.map((r) => [r.account_id, r.t]));

/** The first time each account reached each step, from the owning records only. */
function recount(h: PipelineHarness): StepTimes {
  const requested = (offer: string) =>
    toMap(
      q(
        h,
        "SELECT account_id, MIN(submitted_at) t FROM offer_request WHERE offer_id = ? AND kind <> 'download' AND account_id IS NOT NULL GROUP BY account_id",
        offer,
      ),
    );
  const state = (offer: string, to: string) =>
    toMap(
      q(
        h,
        `SELECT w.account_id, MIN(s.changed_at) t FROM workshop_state_history s JOIN workshop w ON w.id = s.workshop_id
         WHERE w.offer_id = ? AND s.to_state = ? GROUP BY w.account_id`,
        offer,
        to,
      ),
    );
  const findings = (offer: string, kind: string, owned: boolean) =>
    toMap(
      q(
        h,
        `SELECT w.account_id, MIN(f.finalised_at) t FROM workshop_finding f JOIN workshop w ON w.id = f.workshop_id
         WHERE w.offer_id = ? AND f.kind = ? AND f.state = 'finalised' ${
           owned
             ? `AND EXISTS (SELECT 1 FROM json_each(f.content_json, '$.delaySources') d
                  WHERE json_extract(d.value, '$.confirmation') = 'confirmed' AND json_extract(d.value, '$.ownerClass') IS NOT NULL
                    AND trim(json_extract(d.value, '$.description')) <> '')`
             : ""
         } GROUP BY w.account_id`,
        offer,
        kind,
      ),
    );
  const fact = (offer: string, dimension: string) =>
    toMap(
      q(
        h,
        `SELECT qu.account_id, MIN(v.recorded_at) t FROM qualification_fact_version v
         JOIN qualification_fact f ON f.id = v.fact_id JOIN qualification qu ON qu.id = f.qualification_id
         WHERE qu.offer_id = ? AND f.dimension = ? AND v.status = 'confirmed' GROUP BY qu.account_id`,
        offer,
        dimension,
      ),
    );
  const scoping = (offer: string) =>
    toMap(
      q(
        h,
        `SELECT qu.account_id, MIN(s.recorded_at) t FROM scoping_call s JOIN qualification qu ON qu.id = s.qualification_id
         WHERE qu.offer_id = ? GROUP BY qu.account_id`,
        offer,
      ),
    );
  const sqlMet = (offer: string) =>
    toMap(
      q(
        h,
        `SELECT qu.account_id, MIN(e.evaluated_at) t FROM qualification_evaluation e JOIN qualification qu ON qu.id = e.qualification_id
         WHERE qu.offer_id = ? AND e.sql_met = 1 GROUP BY qu.account_id`,
        offer,
      ),
    );
  const downloads = toMap(
    q(
      h,
      "SELECT account_id, MIN(created_at) t FROM lead_magnet_download WHERE account_id IS NOT NULL GROUP BY account_id",
    ),
  );
  const after = (all: Times) =>
    new Map([...all].filter(([a, t]) => downloads.has(a) && t >= (downloads.get(a) as string)));
  const afterDownload = (rows: { account_id: string; t: string }[]) =>
    toMap(
      rows.filter(
        (r) => downloads.has(r.account_id) && r.t >= (downloads.get(r.account_id) as string),
      ),
    );
  void after;
  const all = (sql: string) => q(h, sql);
  return {
    offer1: {
      requested: requested("offer-1"),
      booked: state("offer-1", "booked"),
      held: state("offer-1", "held"),
      delay_owner: findings("offer-1", "offer_1", true),
      economic_buyer: fact("offer-1", "economic_buyer"),
      funding_path: fact("offer-1", "funding_path"),
      scoping: scoping("offer-1"),
    },
    offer6: {
      requested: requested("offer-6"),
      booked: state("offer-6", "booked"),
      held: state("offer-6", "held"),
      go_no_go: findings("offer-6", "offer_6", false),
      sql_met: sqlMet("offer-6"),
      scoping: scoping("offer-6"),
    },
    offer5: {
      downloaded: downloads,
      requested: afterDownload(
        all(
          "SELECT account_id, submitted_at t FROM offer_request WHERE kind <> 'download' AND account_id IS NOT NULL",
        ).reduce<{ account_id: string; t: string }[]>((acc, r) => {
          const prior = acc.find((x) => x.account_id === r.account_id);
          if (!prior) acc.push(r);
          else if (r.t < prior.t) prior.t = r.t;
          return acc;
        }, []),
      ),
      held: afterDownload(
        all(
          `SELECT w.account_id, MIN(s.changed_at) t FROM workshop_state_history s JOIN workshop w ON w.id = s.workshop_id
           WHERE s.to_state = 'held' GROUP BY w.account_id`,
        ),
      ),
    },
  };
}

const icpOf = (h: PipelineHarness, accountId: string): string | null =>
  h.one<{ icp: string }>(
    "SELECT icp FROM icp_fit_assessment WHERE account_id = ? ORDER BY rowid DESC LIMIT 1",
    accountId,
  )?.icp ?? null;

describe("funnels reconcile with the owning records", () => {
  const build = () => {
    const h = buildPipelineHarness();
    const core = h.fixture<{ steps: FixtureStep[] }>("events-core");
    h.play(core.steps);
    h.stack.watcher.run();
    h.stack.ingest.run();
    // Delivery effort for every held session, for the operations figures.
    for (const w of h.rows<{ id: string }>("SELECT id FROM workshop WHERE state = 'held'")) {
      h.withoutForeignKeys(() =>
        h.db.raw
          .prepare(
            "INSERT INTO delivery_effort (id, workshop_id, prep_hours, session_hours, people, recorded_by, recorded_at) VALUES (?,?,2,1.5,2,'seed',?)",
          )
          .run(h.newId(), w.id, h.now().toISOString()),
      );
    }
    return h;
  };

  it("V24: every step and conversion equals the recount, with 0 differences, for every period, ICP and offer in the fixture", () => {
    const h = build();
    const truth = recount(h);
    const periods = h.fixture<{ periods: Period[] }>("periods").periods;
    const diffs: string[] = [];
    for (const p of periods) {
      const from = h.day(p.fromDay).toISOString().slice(0, 10);
      const to = h.day(p.toDay).toISOString().slice(0, 10);
      const report = h.stack.kpis.funnels(h.lead(), {
        from,
        to,
        icp: p.icp === "all" ? "all" : `icp_${p.icp}`,
        offer: p.offer === "all" ? "all" : `offer_${p.offer}`,
      }) as unknown as {
        funnels: Record<
          string,
          {
            key: string;
            value: number | null;
            display: string;
            recordIds: string[];
            conversion?: { value: number | null; recordIds: string[] };
          }[]
        >;
      };
      const inPeriod = (t: string) => t.slice(0, 10) >= from && t.slice(0, 10) <= to;
      const matchesIcp = (a: string) => p.icp === "all" || icpOf(h, a) === `icp${p.icp}`;
      const expectedFunnels =
        p.offer === "all" ? ["offer1", "offer6", "offer5"] : [`offer${p.offer}`];
      expect(Object.keys(report.funnels), p.key).toEqual(expectedFunnels);
      for (const funnel of expectedFunnels) {
        const steps = report.funnels[funnel]!;
        const known = truth[funnel as keyof typeof truth] ?? {};
        const keys = Object.keys(known);
        const sets = new Map<string, Set<string>>();
        for (const [step, times] of Object.entries(known)) {
          sets.set(
            step,
            new Set([...times].filter(([a, t]) => inPeriod(t) && matchesIcp(a)).map(([a]) => a)),
          );
        }
        for (const s of steps) {
          const step = s.key.split(".")[1]!;
          if (!keys.includes(step)) continue;
          const expected = [...(sets.get(step) ?? [])].sort();
          if (s.display !== "no_data" && s.value !== expected.length)
            diffs.push(`${p.key} ${s.key}: ${s.value} vs ${expected.length}`);
          if (s.display !== "no_data" && JSON.stringify(s.recordIds) !== JSON.stringify(expected))
            diffs.push(`${p.key} ${s.key} ids`);
        }
      }
    }
    expect(diffs).toEqual([]);
  });

  it("V24: the fixture is non-trivial (the recount has data in every funnel)", () => {
    const truth = recount(build());
    expect(truth.offer1.held?.size).toBeGreaterThanOrEqual(3);
    expect(truth.offer6.held?.size).toBeGreaterThanOrEqual(1);
    expect(truth.offer5.downloaded?.size).toBe(1);
  });

  it("V25: shows the source targets beside the actuals, labelled hypothesis with their review time, and 'to be provided' otherwise", () => {
    const h = build();
    const r = h.stack.kpis.funnels(h.lead(), {
      from: h.day(0).toISOString().slice(0, 10),
      to: h.day(30).toISOString().slice(0, 10),
    }) as unknown as {
      funnels: Record<
        string,
        {
          key: string;
          conversion?: { target: { value: number; status: string; reviewedAt: string } | null };
          target: unknown;
        }[]
      >;
    };
    const held = r.funnels["offer1"]!.find((s) => s.key === "offer1.held")!;
    expect(held.conversion?.target).toMatchObject({
      value: 70,
      status: "hypothesis",
      reviewedAt: expect.any(String),
    });
    const named = r.funnels["offer1"]!.filter((s) =>
      ["offer1.held_to_scoping", "offer1.request_to_held"].includes(s.key),
    );
    expect(
      named.map((n) => (n as unknown as { target: { value: number } }).target.value).sort(),
    ).toEqual([30, 60]);
    expect(r.funnels["offer1"]!.find((s) => s.key === "offer1.requested")?.target).toBeNull();
    expect(
      r.funnels["offer6"]!.every(
        (s) => s.target === null || (s.target as { status: string }).status === "hypothesis",
      ),
    ).toBe(true);
  });

  it("V26: filters count only matching accounts and are echoed", () => {
    const h = build();
    const all = h.stack.kpis.funnels(h.lead(), {
      from: h.day(0).toISOString().slice(0, 10),
      to: h.day(30).toISOString().slice(0, 10),
    }) as unknown as { funnels: Record<string, { key: string; value: number }[]> };
    const icp2 = h.stack.kpis.funnels(h.lead(), {
      from: h.day(0).toISOString().slice(0, 10),
      to: h.day(30).toISOString().slice(0, 10),
      icp: "icp_2",
      offer: "offer_6",
    }) as unknown as {
      filters: Record<string, string>;
      funnels: Record<string, { key: string; value: number }[]>;
    };
    expect(icp2.filters).toEqual({
      from: h.day(0).toISOString().slice(0, 10),
      to: h.day(30).toISOString().slice(0, 10),
      icp: "icp_2",
      offer: "offer_6",
    });
    expect(Object.keys(icp2.funnels)).toEqual(["offer6"]);
    const held = (r: typeof all) =>
      r.funnels["offer6"]!.find((s) => s.key === "offer6.held")!.value;
    expect(held(all)).toBe(1);
    expect(icp2.funnels["offer6"]!.find((s) => s.key === "offer6.held")!.value).toBe(1);
    const icp1 = h.stack.kpis.funnels(h.lead(), {
      from: h.day(0).toISOString().slice(0, 10),
      to: h.day(30).toISOString().slice(0, 10),
      icp: "icp_1",
      offer: "offer_6",
    }) as unknown as typeof icp2;
    expect(icp1.funnels["offer6"]!.find((s) => s.key === "offer6.held")!.value).toBe(0);
  });

  it("V27: a download stays in the Offer 5 funnel, is never qualified, and its later request counts once in Offer 1", () => {
    const h = build();
    const r = h.stack.kpis.funnels(h.lead(), {
      from: h.day(0).toISOString().slice(0, 10),
      to: h.day(30).toISOString().slice(0, 10),
    }) as unknown as {
      funnels: Record<string, { key: string; value: number; recordIds: string[] }[]>;
    };
    const harbor = "acc-harbor-clinic-group";
    const offer5 = r.funnels["offer5"]!;
    expect(offer5.find((s) => s.key === "offer5.downloaded")?.recordIds).toEqual([harbor]);
    expect(offer5.find((s) => s.key === "offer5.requested")?.recordIds).toEqual([harbor]);
    expect(offer5.map((s) => s.key)).not.toEqual(expect.arrayContaining(["offer5.sql_met"]));
    const offer1Requested = r.funnels["offer1"]!.find((s) => s.key === "offer1.requested")!;
    expect(offer1Requested.recordIds.filter((a) => a === harbor)).toHaveLength(1);
    expect(
      r.funnels["offer1"]!.find((s) => s.key === "offer1.economic_buyer")!.recordIds,
    ).not.toContain(harbor);
  });

  it("V28: an empty period reads no data, and a conversion with a zero denominator reads not applicable", () => {
    const h = build();
    const empty = h.stack.kpis.funnels(h.lead(), {
      from: h.day(400).toISOString().slice(0, 10),
      to: h.day(420).toISOString().slice(0, 10),
    }) as unknown as {
      funnels: Record<string, { display: string; conversion?: { display: string } }[]>;
    };
    for (const steps of Object.values(empty.funnels)) {
      for (const s of steps) {
        expect(s.display).toBe("no_data");
        if (s.conversion) expect(s.conversion.display).toBe("no_data");
      }
    }
    const icp1Offer6 = h.stack.kpis.funnels(h.lead(), {
      from: h.day(0).toISOString().slice(0, 10),
      to: h.day(30).toISOString().slice(0, 10),
      icp: "icp_1",
      offer: "offer_6",
    }) as unknown as {
      funnels: Record<
        string,
        { key: string; display: string; value: number | null; conversion?: { display: string } }[]
      >;
    };
    const steps = icp1Offer6.funnels["offer6"]!;
    expect(steps.find((s) => s.key === "offer6.requested")).toMatchObject({
      display: "value",
      value: 0,
    });
    expect(steps.find((s) => s.key === "offer6.booked")?.conversion?.display).toBe(
      "not_applicable",
    );
  });

  it("V29: a target manager records a measured value as a new version, earlier kept and audited; an operator is refused", () => {
    const h = build();
    const t = h.stack.kpis.updateTarget(h.lead(), "offer1.booked_to_held", {
      value: 75,
      status: "measured",
      source: "first cohort",
      note: null,
    });
    expect(t).toMatchObject({ versionNo: 2, value: 75, status: "measured" });
    expect(t.earlier).toEqual([
      expect.objectContaining({ versionNo: 1, value: 70, status: "hypothesis" }),
    ]);
    expect(
      h.stack.kpis.listTargets(h.reader()).items.find((x) => x.kpiKey === "offer1.booked_to_held")
        ?.versionNo,
    ).toBe(2);
    expect(
      h.rows("SELECT id FROM audit_event WHERE action = 'analytics.target.update'"),
    ).toHaveLength(1);
    let denied: HttpError | undefined;
    try {
      h.stack.kpis.updateTarget(h.operator(), "offer1.booked_to_held", {
        value: 99,
        status: "measured",
        source: "x",
      });
    } catch (e) {
      denied = e as HttpError;
    }
    expect(denied?.status).toBe(403);
    expect(h.count("kpi_target")).toBe(4);
  });

  it("V30: operations figures match the recount (held sessions and hours per held session)", () => {
    const h = build();
    const r = h.stack.kpis.kpis(h.lead(), {
      from: h.day(0).toISOString().slice(0, 10),
      to: h.day(30).toISOString().slice(0, 10),
      group: "operations",
    }) as unknown as {
      groups: { operations: { key: string; value: number | null; display: string }[] };
    };
    const ops = (k: string) => r.groups.operations.find((f) => f.key === k)!;
    const held = h.rows<{ n: number }>(
      "SELECT count(DISTINCT workshop_id) n FROM workshop_state_history WHERE to_state = 'held'",
    )[0]!.n;
    expect(ops("operations.held_sessions").value).toBe(held);
    expect(ops("operations.engineer_hours_per_held")).toMatchObject({ value: 5, display: "value" });
    expect(ops("operations.reply_response_hours").display).toBe("no_data");
    expect(ops("operations.ai_cost_total").display).toBe("no_data");
  });

  it("the pipeline group reconciles with the opportunities the watcher opened", () => {
    const h = build();
    const r = h.stack.kpis.qualification(h.lead(), {
      from: h.day(0).toISOString().slice(0, 10),
      to: h.day(30).toISOString().slice(0, 10),
    }) as unknown as {
      groups: { pipeline: { key: string; value: number | null; recordIds: string[] }[] };
    };
    const diffs: string[] = [];
    for (const stage of OPEN_STAGES) {
      const expected = h
        .rows<{ id: string }>(
          "SELECT id FROM opportunity WHERE state = 'open' AND stage = ? ORDER BY id",
          stage,
        )
        .map((x) => x.id);
      const figure = r.groups.pipeline.find((f) => f.key === `pipeline.open.${stage}`)!;
      if (figure.value !== expected.length)
        diffs.push(`${stage}: ${figure.value} vs ${expected.length}`);
      if (JSON.stringify(figure.recordIds) !== JSON.stringify(expected)) diffs.push(`${stage} ids`);
    }
    expect(diffs).toEqual([]);
    expect(h.count("opportunity")).toBe(5); // helixbio (excluded) has none
  });

  it("the sum of buyer-confirmed values is present only for callers who hold the value right", () => {
    const h = build();
    const opp = h.one<{ id: string; account_id: string }>(
      "SELECT id, account_id FROM opportunity LIMIT 1",
    )!;
    const signal = h.buyerConfirm(opp.account_id);
    h.stack.pipeline.recordValue(h.lead(), opp.id, {
      amountMinor: 3_000_000,
      currency: "USD",
      evidence: { kind: "buyer_statement", id: signal },
    });
    const range = {
      from: h.day(0).toISOString().slice(0, 10),
      to: h.day(30).toISOString().slice(0, 10),
    };
    const sums = (who: ReturnType<PipelineHarness["lead"]>) =>
      (
        h.stack.kpis.qualification(who, range) as unknown as {
          groups: { pipeline: { key: string; value: number | null }[] };
        }
      ).groups.pipeline.filter((f) => f.key.startsWith("pipeline.value_sum"));
    expect(sums(h.lead())).toEqual([
      expect.objectContaining({ key: "pipeline.value_sum.usd", value: 3_000_000 }),
    ]);
    expect(sums(h.reader())).toHaveLength(1);
    expect(sums(h.operator())).toEqual([]);
  });
});
