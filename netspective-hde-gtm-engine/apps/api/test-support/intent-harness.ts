import type { FakeRule } from "@gtm/providers";
import type { CatalogueActor } from "../src/platform/catalogue.js";
import { applyOptOut } from "../src/modules/contacts/index.js";
import { RuleSetService } from "../src/modules/offers/index.js";
import {
  IntentActions,
  IntentEvaluator,
  IntentNightly,
  IntentRequests,
  IntentStateBuilder,
  IntentWatcher,
} from "../src/modules/intent/index.js";
import { contentSeed } from "./content-seed.js";
import {
  buildQualificationHarness,
  type QualificationHarnessOptions,
} from "./qualification-harness.js";

// The intent harness (feature 011, task T014): the real intent services on top of the qualification harness (which
// holds the catalogue, offers and routing, workshops and qualification stacks), a fake clock, the fake model and
// the synthetic organisations of docs/context/04-acceptance-scenarios.md. Synthetic data only.

export interface IntentHarnessOptions extends QualificationHarnessOptions {
  /** Switch the GTM Reasoning Agent on (off by default, as in configuration). */
  intentAi?: boolean;
}

const SYSTEM = { userId: null, actorType: "system" as const, correlationId: null };

export function buildIntentHarness(options: IntentHarnessOptions = {}) {
  const llmRules: FakeRule[] = options.llmRules ?? [];
  const q = buildQualificationHarness({ ...options, llmRules });
  const { db, now } = q;
  const seed = contentSeed(db, now);
  const builder = new IntentStateBuilder({
    db,
    routing: q.builder,
    // The qualification stack's `rules` shadows the routing rule sets in the harness: read them directly.
    ruleSets: new RuleSetService(db),
    supportedMinBand: "medium",
    hypotheses: q.hypotheses,
    consent: q.consent,
  });
  const evaluator = new IntentEvaluator(db, builder, {
    gateway: q.gateway,
    enabled: options.intentAi ?? false,
    capMicros: 200_000,
    notifier: q.notifier,
  });
  const actions = new IntentActions(db);
  const watcher = new IntentWatcher(db, evaluator, { batchSeconds: 10 }, now, q.capacity);
  const nightly = new IntentNightly(db, evaluator, now);
  const requests = new IntentRequests(db, evaluator, actions, watcher);

  const evaluate = (
    accountId: string,
    trigger: "request" | "event" | "nightly" | "go_live" = "request",
  ) => evaluator.evaluate(accountId, { trigger, actor: SYSTEM, now: now() });
  const current = (accountId: string) => actions.currentOf(db.raw, accountId);
  /** The account's current action, after evaluating it. */
  const evaluated = async (accountId: string) => {
    await evaluate(accountId);
    return current(accountId);
  };

  /** An approved, current supporting signal for the account (feature 003). */
  const signal = (accountId: string, over: Parameters<typeof seed.signal>[1] = {}) =>
    seed.signal(accountId, over);
  const contradict = (a: string, b: string) => {
    const [x, y] = a < b ? [a, b] : [b, a];
    db.raw
      .prepare(
        "INSERT INTO signal_contradiction (id, signal_a, signal_b, created_by, created_at) VALUES (?,?,?,?,?)",
      )
      .run(`contra-${x}-${y}`, x, y, "analyst-1", now().toISOString());
  };

  /** A buyer-confirmed statement (feature 010's confirm path records a manual, human, buyer_confirmed signal). */
  let buyerSeq = 0;
  const buyerConfirm = (accountId: string, observedAt = now().toISOString()) => {
    const id = `sig-buyer-${accountId}-${++buyerSeq}`;
    const at = now().toISOString();
    db.raw
      .prepare(
        `INSERT INTO signal (id, account_id, type_key, taxonomy_version, source_id, source_ref, source_ref_normalised,
           observation, observed_at, collected_at, reliability, extraction_method, extraction_confidence,
           evidence_status, review_status, freshness_days, fresh_until, retention_policy, retain_until,
           sensitivity, content_fingerprint, created_by, created_by_type, created_at, updated_at)
         VALUES (?,?,'implementation_guide_change',1,'default-source-official_publication',?,?,
           'The buyer said sender onboarding takes weeks.',?,?,'high','manual','high','buyer_confirmed','pending',180,?,
           'business_record','2099-01-01T00:00:00.000Z','business_contact',?,'operator-1','human',?,?)`,
      )
      .run(
        id,
        accountId,
        `ref-${id}`,
        `ref-${id}`,
        observedAt,
        at,
        new Date(now().getTime() + 180 * 86_400_000).toISOString(),
        `fp-${id}`,
        at,
        at,
      );
    db.transaction((tx) =>
      tx
        .prepare(
          `INSERT INTO outbox_event (id, type, schema_version, occurred_at, actor_id, actor_type, payload, provenance)
           VALUES (?, 'buyer_statement.confirmed', 1, ?, 'operator-1', 'human', ?, '{}')`,
        )
        .run(`ev-${id}`, at, JSON.stringify({ extract_id: `x-${id}`, signal_id: id })),
    );
    return id;
  };

  /** Synthetic organisations: their ICP fit, contacts, hypotheses and signals, as the acceptance scenarios say. */
  const northvale = () => {
    const o = q.org("northvale", [["sender_onboarding_friction", "observed"]]);
    const c = q.contact(o.id, "alex@northvale-hie.example", {
      consent: "given",
      buyerRole: "integration_lead",
    });
    const h = q.hypothesis(o.id, "onboarding_friction", { status: "untested", band: "medium" });
    const s = signal(o.id);
    seed.link(h, s, "supporting");
    return { o, c, h, s };
  };
  const riverbend = () => {
    const o = q.org("riverbend", [
      ["mid_size_judgement", "derived_interpretation"],
      ["stalled_ai_pilot", "buyer_confirmed"],
    ]);
    const c = q.contact(o.id, "casey@riverbend-health.example", { consent: "given" });
    const h = q.hypothesis(o.id, "pilot_input_quality", { status: "untested", band: "medium" });
    const s = signal(o.id);
    seed.link(h, s, "supporting");
    return { o, c, h, s };
  };
  const summitcare = () => {
    const o = q.org("summitcare", [["mid_size_judgement", "derived_interpretation"]]);
    const c = q.contact(o.id, "sam@summitcare-health.example", { consent: "given" });
    return { o, c };
  };
  const helixbio = () => {
    const o = q.org("helixbio");
    const c = q.contact(o.id, "lee@helixbio.example", { consent: "given" });
    return { o, c };
  };

  /** Scenario G: fill Offer 6 for the period (its seeded limit). */
  const fillOffer6 = () => q.fillCapacity(q.offerId(6), 3);
  /** A contact unsubscribes (feature 009/010 single opt-out path). */
  const unsubscribe = (contact: { id: string; emailHash: string }) =>
    db.transaction((tx) =>
      applyOptOut(
        tx,
        {
          contactId: contact.id,
          emailHash: contact.emailHash,
          kind: "unsubscribe",
          source: "link",
        },
        now,
      ),
    );
  /**
   * Script the fake model's answer to the gtm-reasoning prompt for one account. `$FIELD:assessmentId` in the
   * output is replaced by the assessment id the evaluation generated.
   */
  const scriptModel = (accountId: string, output: unknown, repeat = true) =>
    llmRules.unshift({
      task: "synthesis",
      whenTextIncludes: ['"allowed":', `"accountId":"${accountId}"`],
      respond: output,
      repeat,
    });

  const decider = (): CatalogueActor => q.operator();
  const outbox = (type: string) =>
    (
      db.raw
        .prepare("SELECT payload FROM outbox_event WHERE type = ? ORDER BY rowid")
        .all(type) as { payload: string }[]
    ).map((r) => JSON.parse(r.payload) as Record<string, unknown>);
  const audit = (action: string) =>
    db.raw
      .prepare("SELECT * FROM audit_event WHERE action = ? ORDER BY rowid")
      .all(action) as Record<string, unknown>[];

  return {
    ...q,
    seed,
    llmRules,
    builder,
    evaluator,
    actions,
    watcher,
    nightly,
    requests,
    evaluate,
    evaluated,
    current,
    signal,
    contradict,
    buyerConfirm,
    northvale,
    riverbend,
    summitcare,
    helixbio,
    fillOffer6,
    unsubscribe,
    scriptModel,
    decider,
    outbox,
    audit,
    SYSTEM,
  };
}

export type IntentHarness = ReturnType<typeof buildIntentHarness>;
