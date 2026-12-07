import { readFileSync } from "node:fs";
import { join } from "node:path";
import { v7 as uuidv7 } from "uuid";
import { loadConfig } from "../src/config/index.js";
import { writeOutbox } from "../src/platform/events/outbox.js";
import { buildPipelineStack } from "../src/pipeline-stack.js";
import { buildIntentHarness, type IntentHarnessOptions } from "./intent-harness.js";
import { makePlayer, makeSeeder, type FixtureStep } from "./pipeline-play.js";

export type { FixtureStep };

// The pipeline harness (feature 012, task T015): the real pipeline, experiments and analytics services on top of
// the intent harness (which holds the qualification, workshops, offers, routing, contacts and intent stacks), a
// fake clock starting on Thursday 2026-11-19, and the synthetic fixtures of tests/fixtures/analytics. Stories add
// their services to `buildPipelineStack`; this file adds the helpers that drive the real owning services.
// Synthetic data only.

const FIXTURES = join(import.meta.dirname, "../../../tests/fixtures/analytics");

export interface PipelineHarnessOptions extends IntentHarnessOptions {
  /** Count events from the start of time as live (default), or set go-live to a later time. */
  goLiveAt?: string;
  /** Switch the fake CRM on (`CRM_PROVIDER=fake`); off by default, as in configuration. */
  crm?: boolean;
}

export function buildPipelineHarness(options: PipelineHarnessOptions = {}) {
  const i = buildIntentHarness(options);
  const { db, now } = i;
  const base = loadConfig({
    NODE_ENV: "test",
    DATABASE_URL: "postgres://gtm:x@localhost:5432/gtm",
  });
  const stack = buildPipelineStack({
    db,
    settings: { ...base.pipeline, crmProvider: options.crm ? "fake" : "none" },
    now,
  });
  const startedAt = now();

  /** Go-live: events at or before this time are written as `backfilled` (migration time by default; here the epoch). */
  const setGoLive = (iso: string) =>
    db.raw.prepare("UPDATE opportunity_cursor SET go_live_at = ? WHERE name = 'outbox'").run(iso);
  setGoLive(options.goLiveAt ?? "1970-01-01T00:00:00.000Z");

  /** The time `n` days after the harness started. */
  const day = (n: number) => new Date(startedAt.getTime() + n * 86_400_000);
  /** Move the fake clock to `n` days after the start (never backwards). */
  const advanceToDay = (n: number) => {
    const delta = day(n).getTime() - now().getTime();
    if (delta > 0) i.advance(delta);
  };

  /** Publish an event as the system at the given time (default: now), through the real outbox. */
  const emit = (type: string, payload: Record<string, unknown>, at: Date = now()): string =>
    db.transaction((tx) =>
      writeOutbox(
        tx,
        {
          type,
          actor: { id: null, type: "system" },
          correlation_id: null,
          causation_id: null,
          idempotency_key: null,
          provenance: { source: "pipeline-harness" },
          payload,
        },
        () => at,
      ),
    );

  /** A synthetic account that is not one of the five stock organisations, with its type and domain. */
  const account = (key: string, over: { name?: string; type?: string } = {}) => {
    const id = `acc-${key}`;
    const at = now().toISOString();
    const name = over.name ?? key;
    db.raw
      .prepare(
        "INSERT INTO account (id, name, name_normalised, created_at, updated_at) VALUES (?,?,?,?,?)",
      )
      .run(id, name, name.toLowerCase(), at, at);
    db.raw
      .prepare(
        "INSERT INTO account_classification (id, account_id, org_type, staffed_bed_count, recorded_at) VALUES (?,?,?,?,?)",
      )
      .run(`cl-${id}`, id, over.type ?? "health_system", null, at);
    db.raw
      .prepare("INSERT INTO account_domain (id, account_id, domain, created_at) VALUES (?,?,?,?)")
      .run(`dom-${id}`, id, `${key}.example`, at);
    return { id, name };
  };

  const { withoutForeignKeys, seedSession } = makeSeeder({ db, day });
  /** A qualification for a session's account: its funding path status and, optionally, a scoping call on `scopingDay`. */
  const seedQualification = (
    accountId: string,
    workshopId: string,
    contactId: string,
    opts: { funding?: "confirmed" | "hypothesised" | "none"; scopingDay?: number },
  ) => {
    const id = `q-seed-${workshopId}`;
    const at = now().toISOString();
    withoutForeignKeys(() => {
      db.raw
        .prepare(
          "INSERT INTO qualification (id, workshop_id, account_id, contact_id, offer_id, created_by, created_at) VALUES (?,?,?,?,'offer-1','seed',?)",
        )
        .run(id, workshopId, accountId, contactId, at);
      db.raw
        .prepare(
          "INSERT INTO qualification_fact (id, qualification_id, dimension, status, current_version_no, lock_no, updated_at) VALUES (?,?,'funding_path',?,1,1,?)",
        )
        .run(`qf-${id}`, id, opts.funding ?? "none", at);
      if (opts.scopingDay !== undefined) {
        db.raw
          .prepare(
            "INSERT INTO scoping_call (id, qualification_id, called_on, attendees, note, recorded_by, recorded_at) VALUES (?,?,?,?,NULL,'seed',?)",
          )
          .run(`sc-${id}`, id, day(opts.scopingDay).toISOString().slice(0, 10), "Lead, buyer", at);
      }
    });
    return id;
  };
  /** A synthetic account with one business contact (permitted basis), for cohorts. */
  const cohortAccount = (key: string, email = `buyer@${key}.example`) => {
    const a = account(key);
    const c = i.contact(a.id, email, { consent: "given" });
    return { accountId: a.id, contactId: c.id, emailHash: c.emailHash, email };
  };

  const people = new Map<string, { accountId: string; contactId: string }>();
  const person = (key: string) => {
    let p = people.get(key);
    if (!p) {
      const a = cohortAccount(key);
      p = { accountId: a.accountId, contactId: a.contactId };
      people.set(key, p);
    }
    return p;
  };
  const { play } = makePlayer({ db, now, day, advanceToDay, emit, person });

  const fixture = <T>(file: "events-core" | "experiment-cohorts" | "periods"): T =>
    JSON.parse(readFileSync(join(FIXTURES, `${file}.json`), "utf8")) as T;

  const rows = <T = Record<string, unknown>>(sql: string, ...args: (string | number | null)[]) =>
    db.raw.prepare(sql).all(...args) as T[];
  const one = <T = Record<string, unknown>>(sql: string, ...args: (string | number | null)[]) =>
    db.raw.prepare(sql).get(...args) as T | undefined;
  const count = (table: string) =>
    (db.raw.prepare(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }).n;
  const newId = () => uuidv7();

  return {
    ...i,
    stack,
    startedAt,
    day,
    advanceToDay,
    setGoLive,
    emit,
    account,
    withoutForeignKeys,
    seedSession,
    seedQualification,
    cohortAccount,
    play,
    fixture,
    rows,
    one,
    count,
    newId,
  };
}

export type PipelineHarness = ReturnType<typeof buildPipelineHarness>;
