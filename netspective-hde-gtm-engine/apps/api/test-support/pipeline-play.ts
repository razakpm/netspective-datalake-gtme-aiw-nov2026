import { v7 as uuidv7 } from "uuid";
import type { SqliteDatabase } from "@gtm/db";

// Synthetic seeding for the pipeline and analytics tests (feature 012): owning records are inserted directly (foreign keys
// off for the insert) and the matching events are published at each step's time, so the watcher, the ingestion and the
// recounts read what the owning features would have written. Shared by the harness and the HTTP scenario test.
// Synthetic data only.

export interface FixtureStep {
  day: number;
  account: string;
  step: string;
  [key: string]: unknown;
}

export interface SeedContext {
  db: SqliteDatabase;
  now: () => Date;
  /** The time `n` days after the start. */
  day: (n: number) => Date;
  advanceToDay: (n: number) => void;
  /** Publish an event as the system at the given time. */
  emit: (type: string, payload: Record<string, unknown>, at?: Date) => string;
  /** A synthetic account and one contact for a key (made once). */
  person: (key: string) => { accountId: string; contactId: string };
}

export function makeSeeder(ctx: Pick<SeedContext, "db" | "day">) {
  const { db, day } = ctx;
  /** Insert owning records directly (foreign keys off for the insert): synthetic rows for tests. */
  const withoutForeignKeys = <T>(fn: () => T): T => {
    db.raw.exec("PRAGMA foreign_keys = OFF");
    try {
      return fn();
    } finally {
      db.raw.exec("PRAGMA foreign_keys = ON");
    }
  };
  let sessionSeq = 0;
  /**
   * An Offer 1 workshop for an account on `day` (days after the harness start). `findings` writes finalised findings with
   * a described, owned, confirmed delay ("confirmed"), an unconfirmed one ("hypothesised"), or none ("none").
   */
  const seedSession = (
    accountId: string,
    contactId: string,
    opts: {
      day: number;
      state?: "booked" | "held" | "findings_recorded" | "closed" | "cancelled" | "no_show";
      findings?: "confirmed" | "hypothesised" | "none";
      offer?: string;
    },
  ) => {
    const id = `ws-seed-${++sessionSeq}`;
    const state = opts.state ?? "held";
    const at = day(opts.day).toISOString();
    withoutForeignKeys(() => {
      db.raw
        .prepare(
          `INSERT INTO workshop (id, request_id, offer_id, intake_id, account_id, contact_id, state, duration_minutes,
             scheduled_at, session_date, booking_id, booking_route, lock_no, created_by, created_at, updated_at, closed_at)
           VALUES (?,?, ?, ?,?,?,?,60,?,?,?, 'manual',1,'seed',?,?,?)`,
        )
        .run(
          id,
          `req-${id}`,
          opts.offer ?? "offer-1",
          `intake-${id}`,
          accountId,
          contactId,
          state,
          at,
          at.slice(0, 10),
          `booking-${id}`,
          at,
          at,
          ["closed", "cancelled", "no_show"].includes(state) ? at : null,
        );
      if ((opts.findings ?? "none") !== "none") {
        db.raw
          .prepare(
            `INSERT INTO workshop_finding (id, workshop_id, version_no, kind, schema_version, content_json, state, lock_no,
               created_by, created_at, updated_at, finalised_by, finalised_at, classification)
             VALUES (?,?,1,'offer_1',1,?,'finalised',1,'seed',?,?,'seed',?, 'non_phi')`,
          )
          .run(
            `wf-${id}`,
            id,
            JSON.stringify({
              delaySources: [
                {
                  description: "Sender onboarding waits on a form",
                  ownerClass: "operator",
                  delay: { kind: "not_quantified" },
                  confirmation: opts.findings,
                },
              ],
            }),
            at,
            at,
            at,
          );
      }
    });
    return id;
  };
  return { withoutForeignKeys, seedSession };
}

export function makePlayer(ctx: SeedContext) {
  const { db, day, advanceToDay, emit } = ctx;
  const { withoutForeignKeys, seedSession } = makeSeeder(ctx);
  const newId = () => uuidv7();
  /** The fixture steps, played in order: owning records are seeded and the matching events published at each step's time. */
  const playedWorkshops = new Map<string, string>();
  const playedQualifications = new Map<string, string>();
  const play = (steps: readonly FixtureStep[]) => {
    const workshops = playedWorkshops;
    const qualifications = playedQualifications;
    const person = ctx.person;
    const offerId = (n: unknown) => `offer-${String(n)}`;
    const history = (workshopId: string, to: string, at: Date) =>
      withoutForeignKeys(() =>
        db.raw
          .prepare(
            "INSERT INTO workshop_state_history (id, workshop_id, from_state, to_state, changed_by, changed_at) VALUES (?,?,NULL,?,'seed',?)",
          )
          .run(newId(), workshopId, to, at.toISOString()),
      );
    for (const step of steps) {
      advanceToDay(step.day);
      const at = day(step.day);
      const { accountId, contactId } = person(step.account);
      const offer = offerId(step["offer"] ?? 1);
      const wkey = `${step.account}:${offer}`;
      switch (step.step) {
        case "account_created":
          emit(
            "account.created",
            { account_id: accountId, org_type: "health_system", source: "import" },
            at,
          );
          break;
        case "researched":
          emit(
            "account.researched",
            {
              run_id: newId(),
              account_id: accountId,
              state: "completed",
              signals_created: 0,
              injection_flags: 0,
            },
            at,
          );
          break;
        case "icp_assessed": {
          const icp = step["icp"] === 2 ? "icp2" : "icp1";
          const id = newId();
          withoutForeignKeys(() =>
            db.raw
              .prepare(
                `INSERT INTO icp_fit_assessment (id, account_id, icp, definition_id, definition_version, status, confidence, basis,
                   met, unmet, missing, contradictory, inputs_hash, assessed_by, assessed_at)
                 VALUES (?,?,?,?,1,?,'medium','["seed"]','[]','[]','[]','[]',?, 'seed',?)`,
              )
              .run(id, accountId, icp, `def-${icp}`, String(step["fit"]), id, at.toISOString()),
          );
          emit(
            "icp.fit_assessed",
            {
              assessment_id: id,
              account_id: accountId,
              icp,
              status: step["fit"],
              definition_version: 1,
            },
            at,
          );
          break;
        }
        case "hypothesis_created":
          emit(
            "hypothesis.created",
            { hypothesis_id: newId(), account_id: accountId, origin: "analyst" },
            at,
          );
          break;
        case "invitation_accepted":
          emit(
            "nba.decided",
            {
              action_id: newId(),
              account_id: accountId,
              action: `invite_offer_${String(step["offer"] ?? 1)}`,
              decision: "accept",
              reason_code: null,
            },
            at,
          );
          break;
        case "reply_received":
          emit(
            "message.replied",
            { reply_id: newId(), message_id: null, account_id: accountId },
            at,
          );
          break;
        case "offer_requested":
        case "lead_magnet_downloaded": {
          const download = step.step === "lead_magnet_downloaded";
          const requestId = newId();
          const forOffer = download ? "offer-5" : offer;
          withoutForeignKeys(() => {
            db.raw
              .prepare(
                `INSERT INTO offer_request (id, offer_id, form_slug, kind, state, email_hash, account_id, contact_id, submitted_at)
                 VALUES (?,?, 'seed-form', ?, 'linked', ?, ?, ?, ?)`,
              )
              .run(
                requestId,
                forOffer,
                download ? "download" : "working_session",
                `hash-${requestId}`,
                accountId,
                contactId,
                at.toISOString(),
              );
            if (download) {
              db.raw
                .prepare(
                  "INSERT INTO lead_magnet_download (id, request_id, offer_id, account_id, contact_id, delivered, created_at) VALUES (?,?,?,?,?,1,?)",
                )
                .run(newId(), requestId, forOffer, accountId, contactId, at.toISOString());
            }
          });
          emit(
            "offer.requested",
            {
              request_id: requestId,
              offer_id: forOffer,
              kind: download ? "download" : "working_session",
            },
            at,
          );
          if (download)
            emit(
              "lead_magnet.downloaded",
              { download_id: newId(), request_id: requestId, delivered: true },
              at,
            );
          break;
        }
        case "workshop_booked": {
          const id = seedSession(accountId, contactId, {
            day: step.day,
            state: "booked",
            findings: "none",
            offer,
          });
          workshops.set(wkey, id);
          history(id, "booked", at);
          emit("workshop.booked", { workshop_id: id, offer_id: offer, reschedule: false }, at);
          break;
        }
        case "workshop_held": {
          let id = workshops.get(wkey);
          if (!id) {
            id = seedSession(accountId, contactId, {
              day: step.day,
              state: "held",
              findings: "none",
              offer,
            });
            workshops.set(wkey, id);
          } else {
            db.raw
              .prepare(
                "UPDATE workshop SET state = 'held', scheduled_at = ?, session_date = ?, updated_at = ? WHERE id = ?",
              )
              .run(at.toISOString(), at.toISOString().slice(0, 10), at.toISOString(), id);
          }
          history(id, "held", at);
          emit("workshop.held", { workshop_id: id, offer_id: offer }, at);
          break;
        }
        case "findings_recorded": {
          const id = workshops.get(wkey)!;
          const unowned = step["owner"] === "unknown";
          withoutForeignKeys(() =>
            db.raw
              .prepare(
                `INSERT INTO workshop_finding (id, workshop_id, version_no, kind, schema_version, content_json, state, lock_no,
                   created_by, created_at, updated_at, finalised_by, finalised_at, classification)
                 VALUES (?,?,1,?,1,?,'finalised',1,'seed',?,?,'seed',?, 'non_phi')`,
              )
              .run(
                newId(),
                id,
                offer === "offer-6" ? "offer_6" : "offer_1",
                JSON.stringify({
                  delaySources: [
                    {
                      description: String(step["delay"]),
                      ownerClass: unowned ? null : "operator",
                      delay: { kind: "not_quantified" },
                      confirmation: step["confirmation"],
                    },
                  ],
                }),
                at.toISOString(),
                at.toISOString(),
                at.toISOString(),
              ),
          );
          emit(
            "workshop.findings_recorded",
            { workshop_id: id, offer_id: offer, version_no: 1, waived: false },
            at,
          );
          break;
        }
        case "qualification_recorded": {
          const workshopId = workshops.get(wkey)!;
          const qid = `q-${workshopId}`;
          qualifications.set(step.account, qid);
          const status = (v: boolean) => (v ? "confirmed" : "unknown");
          withoutForeignKeys(() => {
            db.raw
              .prepare(
                "INSERT INTO qualification (id, workshop_id, account_id, contact_id, offer_id, created_by, created_at) VALUES (?,?,?,?,?,'seed',?)",
              )
              .run(qid, workshopId, accountId, contactId, offer, at.toISOString());
            const facts: [string, string][] = [
              ["problem", step["problem"] === "validated" ? "confirmed" : "unknown"],
              ["economic_buyer", status(step["economic_buyer"] === true)],
              ["funding_path", String(step["funding"] ?? "none")],
            ];
            for (const [dimension, st] of facts) {
              const fid = `qf-${qid}-${dimension}`;
              db.raw
                .prepare(
                  "INSERT INTO qualification_fact (id, qualification_id, dimension, status, current_version_no, lock_no, updated_at) VALUES (?,?,?,?,1,1,?)",
                )
                .run(fid, qid, dimension, st, at.toISOString());
              db.raw
                .prepare(
                  `INSERT INTO qualification_fact_version (id, fact_id, version_no, status, source, occurred_on, basis, recorded_by, recorded_at)
                   VALUES (?,?,1,?,?,?,?, 'seed', ?)`,
                )
                .run(
                  newId(),
                  fid,
                  st,
                  ["confirmed", "none"].includes(st) ? "call" : null,
                  ["confirmed", "none"].includes(st) ? at.toISOString().slice(0, 10) : null,
                  st === "hypothesised" ? "Stated by the buyer." : null,
                  at.toISOString(),
                );
            }
            const evalId = newId();
            db.raw
              .prepare(
                `INSERT INTO qualification_evaluation (id, qualification_id, rule_id, rule_version_no, offer_key, sql_met, conditions_json,
                   facts_read_json, trigger, evaluated_at) VALUES (?,?, 'seed-rule',1,?,?, '[]','[]','read',?)`,
              )
              .run(evalId, qid, offer, step["sql"] === true ? 1 : 0, at.toISOString());
            if (step["outcome"] === "qualified") {
              db.raw
                .prepare(
                  `INSERT INTO qualification_outcome (id, qualification_id, outcome, evaluation_id, sql_met, recorded_by, recorded_at)
                   VALUES (?,?, 'qualified', ?, 1, 'seed', ?)`,
                )
                .run(newId(), qid, evalId, at.toISOString());
            }
          });
          const base = { qualification_id: qid, account_id: accountId, offer_id: offer };
          if (step["problem"] === "validated") emit("problem.validated", base, at);
          if (step["economic_buyer"] === true) emit("economic_buyer.identified", base, at);
          if (step["funding"] === "confirmed") emit("funding_path.confirmed", base, at);
          emit(
            "qualification.updated",
            {
              qualification_id: qid,
              offer_id: offer,
              sql_met: step["sql"] === true,
              outcome: step["outcome"] === "qualified" ? "qualified" : null,
              rule_version_no: 1,
            },
            at,
          );
          break;
        }
        case "scoping_call_recorded": {
          const qid = qualifications.get(step.account)!;
          const id = newId();
          withoutForeignKeys(() =>
            db.raw
              .prepare(
                "INSERT INTO scoping_call (id, qualification_id, called_on, attendees, note, recorded_by, recorded_at) VALUES (?,?,?,?,NULL,'seed',?)",
              )
              .run(id, qid, at.toISOString().slice(0, 10), "Lead, buyer", at.toISOString()),
          );
          emit(
            "scoping_call.recorded",
            { scoping_call_id: id, qualification_id: qid, account_id: accountId },
            at,
          );
          break;
        }
        default:
          throw new Error(`unknown fixture step ${step.step}`);
      }
    }
    return { workshops, qualifications };
  };

  return { play };
}
