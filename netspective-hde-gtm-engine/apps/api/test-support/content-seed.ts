import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { SqliteDatabase } from "@gtm/db";
import { IcpService } from "../src/modules/icp/index.js";

// Seed helpers for feature 009 tests over tests/fixtures/content (task T019). Plain SQL on a migrated,
// seeded database, so the service harness and the HTTP fixture seed the same synthetic data.

const FIXTURES = join(import.meta.dirname, "../../../tests/fixtures/content");
const fixture = <T>(name: string): T =>
  JSON.parse(readFileSync(join(FIXTURES, `${name}.json`), "utf8")) as T;

export interface OrgFixture {
  key: string;
  id: string;
  name: string;
  type: string;
  domain: string;
  country: string | null;
  icp: string;
  fit: string;
  hypothesis: { category: string; status: string; band: "low" | "medium" | "high" } | null;
  signals: { typeKey: string; count: number; approved: boolean };
}
export interface ContactFixture {
  key: string;
  org: string;
  email: string;
  role: string;
  buyerRole?: string;
  state: string;
  expect: string[];
}
export interface ClaimFixture {
  key: string;
  text: string;
  class: string;
  status: string;
  evidence: "valid" | "expired";
  internalOnly?: boolean;
}

export const CONTENT_FIXTURES = {
  orgs: fixture<{ orgs: OrgFixture[] }>("orgs").orgs,
  contacts: fixture<{ contacts: ContactFixture[] }>("contacts").contacts,
  claims: fixture<{ claims: ClaimFixture[] }>("claims").claims,
};

let seq = 0;

export function contentSeed(db: SqliteDatabase, now: () => Date) {
  const signal = (
    accountId: string,
    over: { review?: string; freshUntil?: string; type?: string; id?: string } = {},
  ): string => {
    const id = over.id ?? `sig-${accountId}-${++seq}`;
    const at = now().toISOString();
    db.raw
      .prepare(
        `INSERT INTO signal (id, account_id, type_key, taxonomy_version, source_id, source_ref, source_ref_normalised,
           observation, observed_at, collected_at, reliability, extraction_method, extraction_confidence,
           evidence_status, review_status, freshness_days, fresh_until, retention_policy, retain_until,
           sensitivity, content_fingerprint, created_by_type, created_at, updated_at)
         VALUES (?,?,?,1,'default-source-official_publication',?,?,'A synthetic public observation.',?,?,'high','manual','high',
           'observed',?,180,?,'business_record','2099-01-01T00:00:00.000Z','public',?,'human',?,?)`,
      )
      .run(
        id,
        accountId,
        over.type ?? "implementation_guide_change",
        `ref-${id}`,
        `ref-${id}`,
        at,
        at,
        over.review ?? "approved",
        over.freshUntil ?? new Date(now().getTime() + 180 * 86_400_000).toISOString(),
        `fp-${id}`,
        at,
        at,
      );
    return id;
  };
  const link = (hypothesisId: string, signalId: string, role: "supporting" | "contradictory") =>
    db.raw
      .prepare(
        "INSERT INTO hypothesis_evidence (id, hypothesis_id, signal_id, role, linked_by_type, linked_at) VALUES (?,?,?,?, 'human', ?)",
      )
      .run(`${hypothesisId}-${signalId}`, hypothesisId, signalId, role, now().toISOString());

  /** An organisation from the fixture, assessed for ICP fit, with its country recorded. */
  const seedOrg = (key: string): OrgFixture => {
    const o = CONTENT_FIXTURES.orgs.find((x) => x.key === key)!;
    if (db.raw.prepare("SELECT 1 FROM account WHERE id = ?").get(o.id)) return o;
    const at = now().toISOString();
    db.raw
      .prepare(
        "INSERT INTO account (id, name, name_normalised, country, created_at, updated_at) VALUES (?,?,?,?,?,?)",
      )
      .run(o.id, o.name, o.name.toLowerCase(), o.country, at, at);
    db.raw
      .prepare(
        "INSERT INTO account_classification (id, account_id, org_type, staffed_bed_count, recorded_at) VALUES (?,?,?,?,?)",
      )
      .run(`cl-${o.id}`, o.id, o.type, o.type === "health_system" ? 250 : null, at);
    db.raw
      .prepare("INSERT INTO account_domain (id, account_id, domain, created_at) VALUES (?,?,?,?)")
      .run(`dom-${o.id}`, o.id, o.domain, at);
    const topic = o.icp === "icp1" ? "sender_onboarding_friction" : "stalled_ai_pilot";
    if (o.fit !== "excluded") {
      db.raw
        .prepare(
          "INSERT INTO evidence_reference (id, account_id, topic, what, where_ref, observed_at, recorded_at, status) VALUES (?,?,?,?,?,?,?,?)",
        )
        .run(`evr-${o.id}`, o.id, topic, "synthetic", "ref", at, at, "observed");
    }
    db.transaction((tx) =>
      new IcpService(db).assess(tx, o.id, {
        actorId: "system",
        actorType: "system",
        correlationId: "corr-seed",
        now,
      }),
    );
    return o;
  };

  /** An accepted hypothesis (validated by default) with one current supporting signal. */
  const hypothesis = (
    accountId: string,
    over: {
      status?: string;
      category?: string;
      band?: "low" | "medium" | "high";
      contradicting?: boolean;
    } = {},
  ) => {
    const id = `hyp-${accountId}-${++seq}`;
    const at = now().toISOString();
    db.raw
      .prepare(
        `INSERT INTO account_hypothesis (id, account_id, origin, acceptance, statement, category, status, confidence_band,
           confidence_explanation, created_by, created_at, updated_at, accepted_by, accepted_at)
         VALUES (?,?,'analyst','accepted','A testable statement about this account.',?,?,?,'synthetic','analyst-1',?,?,'analyst-1',?)`,
      )
      .run(
        id,
        accountId,
        over.category ?? "onboarding_friction",
        over.status ?? "validated",
        over.band ?? "high",
        at,
        at,
        at,
      );
    const signalId = signal(accountId);
    link(id, signalId, "supporting");
    let contradictingId: string | null = null;
    if (over.contradicting) {
      contradictingId = signal(accountId, { type: "data_quality_issue" });
      link(id, contradictingId, "contradictory");
    }
    return { id, signalId, contradictingId };
  };

  const cluster = (accountId: string, n = 3, type = "implementation_guide_change") =>
    Array.from({ length: n }, () => signal(accountId, { type }));

  return { signal, link, seedOrg, hypothesis, cluster };
}
