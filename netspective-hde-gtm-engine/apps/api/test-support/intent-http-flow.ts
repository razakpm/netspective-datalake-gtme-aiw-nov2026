import { IcpService } from "../src/modules/icp/index.js";
import { actorAs } from "./content-http-flow.js";
import { contentSeed } from "./content-seed.js";
import type { IdentityFixture } from "./identity-fixture.js";

// Feature 011 setup on the HTTP identity fixture, through the real services: the synthetic organisations of
// docs/context/04-acceptance-scenarios.md with their ICP fit, a contact, and (where the scenario has one) an
// untested hypothesis with a current supporting signal. Synthetic data only.

const ORGS = {
  northvale: {
    id: "acc-northvale",
    name: "Northvale HIE",
    type: "health_information_exchange",
    domain: "northvale-hie.example",
    topic: ["sender_onboarding_friction", "observed"],
    category: "onboarding_friction",
  },
  riverbend: {
    id: "acc-riverbend",
    name: "Riverbend Health",
    type: "health_system",
    domain: "riverbend-health.example",
    topic: ["stalled_ai_pilot", "buyer_confirmed"],
    category: "pilot_input_quality",
  },
  summitcare: {
    id: "acc-summitcare",
    name: "SummitCare Health",
    type: "health_system",
    domain: "summitcare-health.example",
    topic: ["mid_size_judgement", "derived_interpretation"],
    category: null,
  },
  helixbio: {
    id: "acc-helixbio",
    name: "Helixbio",
    type: "biotech",
    domain: "helixbio.example",
    topic: null,
    category: null,
  },
} as const;
export type IntentOrg = keyof typeof ORGS;

export function intentSeed(f: IdentityFixture) {
  const now = () => f.clock.now;
  const seed = contentSeed(f.db, now);
  const org = (key: IntentOrg) => {
    const o = ORGS[key];
    const at = now().toISOString();
    const run = (sql: string, ...args: (string | number | null)[]) =>
      f.db.raw.prepare(sql).run(...args);
    run(
      "INSERT INTO account (id, name, name_normalised, created_at, updated_at) VALUES (?,?,?,?,?)",
      o.id,
      o.name,
      o.name.toLowerCase(),
      at,
      at,
    );
    run(
      "INSERT INTO account_classification (id, account_id, org_type, staffed_bed_count, recorded_at) VALUES (?,?,?,?,?)",
      `cl-${o.id}`,
      o.id,
      o.type,
      null,
      at,
    );
    run(
      "INSERT INTO account_domain (id, account_id, domain, created_at) VALUES (?,?,?,?)",
      `dom-${o.id}`,
      o.id,
      o.domain,
      at,
    );
    if (o.topic)
      run(
        "INSERT INTO evidence_reference (id, account_id, topic, what, where_ref, observed_at, recorded_at, status) VALUES (?,?,?,?,?,?,?,?)",
        `evr-${o.id}`,
        o.id,
        o.topic[0],
        "synthetic",
        "ref",
        at,
        at,
        o.topic[1],
      );
    f.db.transaction((tx) =>
      new IcpService(f.db).assess(tx, o.id, {
        actorId: "system",
        actorType: "system",
        correlationId: "seed",
        now,
      }),
    );
    const contact = f.db.transaction((tx) =>
      f.routing.contacts.findOrCreateByBusinessEmail(
        tx,
        {
          email: `buyer@${o.domain}`,
          role: "Integration Lead",
          accountId: o.id,
          source: "first_party_form",
          basis: "b2b_legitimate_interest",
          documentedOrigin: "synthetic",
        },
        { actorId: "system", actorType: "system", correlationId: "seed", now },
      ),
    );
    if (!contact.ok) throw new Error(`contact refused: ${contact.code}`);
    if (o.category) {
      const h = `hyp-${o.id}`;
      run(
        `INSERT INTO account_hypothesis (id, account_id, origin, acceptance, statement, category, status, confidence_band,
           confidence_explanation, created_by, created_at, updated_at, accepted_by, accepted_at)
         VALUES (?,?,'analyst','accepted','A testable statement about this account.',?,'untested','medium','synthetic','analyst-1',?,?,'analyst-1',?)`,
        h,
        o.id,
        o.category,
        at,
        at,
        at,
      );
      seed.link(h, seed.signal(o.id), "supporting");
    }
    return { accountId: o.id, contactId: contact.contactId };
  };
  /** Scenario G: Offer 6 reaches its seeded monthly limit. */
  const fillOffer6 = () => {
    for (let i = 0; i < 3; i++)
      f.catalogue.bookings.record(actorAs(f, "sales_service_lead"), "offer-6", {
        sessionDate: now().toISOString().slice(0, 10),
        externalRef: `fill-offer-6-${i}`,
      });
  };
  return { org, fillOffer6 };
}
