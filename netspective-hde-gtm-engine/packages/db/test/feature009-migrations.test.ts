import { describe, expect, it } from "vitest";
import { migrate, SqliteDatabase } from "../src/index.js";
import { COLUMN_CLASSIFICATION } from "../src/classification.js";

// Migrations 0027 to 0029 (feature 009, data-model.md): constraints, triggers, the seed and the schema scan.
const now = "2026-12-03T00:00:00.000Z";
type V = string | number | null;
const TABLES = [
  "content_opportunity",
  "content_opportunity_source",
  "content_opportunity_history",
  "content_asset",
  "content_asset_version",
  "content_claim_link",
  "content_review",
  "campaign",
  "campaign_history",
  "campaign_recipient",
  "eligibility_check",
  "message",
  "message_approval",
  "message_approval_message",
  "send_attempt",
  "delivery_event",
  "unsubscribe_token",
  "email_optout",
  "sender_identity",
  "sender_identity_check",
  "email_compliance_policy",
];
const APPEND_ONLY: Record<string, string> = {
  content_opportunity_source: "s1",
  content_opportunity_history: "h1",
  content_asset_version: "v1",
  content_review: "r1",
  campaign_history: "ch1",
  eligibility_check: "e1",
  message_approval: "a1",
  send_attempt: "sa1",
  delivery_event: "de1",
  email_optout: "o1",
  sender_identity: "si1",
  sender_identity_check: "sc1",
};

function insert(db: SqliteDatabase, table: string, row: Record<string, V>) {
  const cols = Object.keys(row);
  db.raw
    .prepare(`INSERT INTO ${table} (${cols.join(",")}) VALUES (${cols.map(() => "?").join(",")})`)
    .run(...Object.values(row));
}
function update(db: SqliteDatabase, table: string, id: string, change: Record<string, V>) {
  const cols = Object.keys(change);
  db.raw
    .prepare(`UPDATE ${table} SET ${cols.map((c) => `${c} = ?`).join(", ")} WHERE id = ?`)
    .run(...Object.values(change), id);
}
const fails = (fn: () => void, pattern: RegExp = /./) => expect(fn).toThrow(pattern);

const opportunity = (db: SqliteDatabase, id = "op1", over: Record<string, V> = {}) =>
  insert(db, "content_opportunity", {
    id,
    icp_key: "icp1",
    persona_key: "integration_lead",
    offer_id: "o1",
    substantive_point: "Senders stall at rejection review",
    status: "idea",
    lock_no: 1,
    created_by: "u1",
    created_at: now,
    updated_at: now,
    ...over,
  });
const version = (db: SqliteDatabase, id: string, over: Record<string, V> = {}) =>
  insert(db, "content_asset_version", {
    id,
    asset_id: "as1",
    version_no: 1,
    core_json: "[]",
    persona_json: "[]",
    account_json: "[]",
    text_hash: "h",
    source: "human",
    created_by: "u1",
    created_at: now,
    ...over,
  });
const recipient = (db: SqliteDatabase, id: string, over: Record<string, V> = {}) =>
  insert(db, "campaign_recipient", {
    id,
    campaign_id: "c1",
    account_id: "a1",
    contact_id: "ct1",
    state: "included",
    rationale_json: "{}",
    rationale_rule_version: "rationale-1",
    eligibility_snapshot_json: "{}",
    eligibility_rule_version: "eligibility-1",
    exclusion_codes_json: "[]",
    uses_uncertain_hypothesis: 0,
    created_by: "u1",
    created_at: now,
    ...over,
  });
const message = (db: SqliteDatabase, id: string, over: Record<string, V> = {}) =>
  insert(db, "message", {
    id,
    campaign_recipient_id: "cr1",
    message_version: 1,
    content_asset_id: "as1",
    content_version_no: 1,
    sender_identity_id: "si1",
    subject: "A practical note on sender onboarding",
    html: "<p>Hello</p>",
    text: "Hello",
    personal_json: "[]",
    headers_json: "{}",
    text_hash: "h",
    findings_json: "[]",
    approval_reasons_json: "[]",
    author_id: "u1",
    state: "draft",
    created_by: "u1",
    created_at: now,
    updated_at: now,
    ...over,
  });

function fresh() {
  const db = new SqliteDatabase();
  migrate(db);
  insert(db, "account", {
    id: "a1",
    name: "Acme",
    name_normalised: "acme",
    created_at: now,
    updated_at: now,
  });
  insert(db, "contact", { id: "ct1", created_at: now, updated_at: now });
  insert(db, "engagement_offer", {
    id: "o1",
    number: 1,
    key: "k1",
    latest_version_no: 1,
    lock_no: 1,
    created_at: now,
  });
  opportunity(db);
  insert(db, "content_asset", {
    id: "as1",
    opportunity_id: "op1",
    title: "Onboarding note",
    current_version_no: 1,
    lock_no: 1,
    created_by: "u1",
    created_at: now,
    updated_at: now,
  });
  version(db, "v1");
  insert(db, "campaign", {
    id: "c1",
    name: "Offer 1 wave",
    icp_key: "icp1",
    offer_id: "o1",
    asset_id: "as1",
    content_version_no: 1,
    kind: "first_time",
    approval_reasons_json: "[]",
    state: "draft",
    lock_no: 1,
    created_by: "u1",
    created_at: now,
    updated_at: now,
  });
  recipient(db, "cr1");
  message(db, "m1");
  return db;
}

describe("schema", () => {
  it("registers every table and column in the column classification", () => {
    const db = fresh();
    for (const t of [...TABLES, "account"]) {
      const registered = Object.keys(COLUMN_CLASSIFICATION[t] ?? {});
      const actual = (db.raw.prepare(`PRAGMA table_info("${t}")`).all() as { name: string }[]).map(
        (c) => c.name,
      );
      expect(registered.sort(), t).toEqual(actual.sort());
    }
  });
  it("has no column that could hold a price, an amount, a secret, a token or an address", () => {
    const db = fresh();
    const banned = new Set([
      "price",
      "fee",
      "amount",
      "currency",
      "discount",
      "password",
      "secret",
      "credential",
    ]);
    for (const t of TABLES) {
      const cols = (db.raw.prepare(`PRAGMA table_info("${t}")`).all() as { name: string }[]).map(
        (c) => c.name,
      );
      for (const c of cols) {
        for (const token of c.split("_")) expect(banned.has(token), `${t}.${c}`).toBe(false);
        if (c.split("_").includes("token")) expect(c, `${t}.${c}`).toBe("token_hash");
        if (c.split("_").includes("email")) expect(c, `${t}.${c}`).toBe("email_hash");
      }
    }
  });
  it("adds a two-letter, upper-case country to the account, null by default", () => {
    const db = fresh();
    expect(
      (db.raw.prepare("SELECT country FROM account WHERE id = 'a1'").get() as { country: V })
        .country,
    ).toBeNull();
    for (const bad of ["us", "USA", "U1", ""])
      fails(() => update(db, "account", "a1", { country: bad }), /CHECK/);
    update(db, "account", "a1", { country: "US" });
  });
  it("seeds compliance policy version 1 for the US, approved by the seed", () => {
    const db = fresh();
    const row = db.raw
      .prepare("SELECT * FROM email_compliance_policy WHERE version_no = 1")
      .get() as Record<string, V>;
    expect(row).toMatchObject({
      status: "approved",
      proposed_by: "system",
      approved_by: "system:seed",
    });
    expect(JSON.parse(row["covered_jurisdictions_json"] as string)).toEqual(["US"]);
  });
});

describe("append-only tables", () => {
  it("refuse UPDATE and DELETE", () => {
    const db = fresh();
    insert(db, "content_opportunity_source", {
      id: "s1",
      opportunity_id: "op1",
      kind: "hypothesis",
      ref_id: "h1",
      role: "supporting",
      added_by: "u1",
      added_at: now,
    });
    insert(db, "content_opportunity_history", {
      id: "h1",
      opportunity_id: "op1",
      to_status: "idea",
      changed_by: "u1",
      changed_at: now,
    });
    insert(db, "content_review", {
      id: "r1",
      version_id: "v1",
      decision: "approved",
      findings_json: "[]",
      reviewer_id: "u2",
      author_id: "u1",
      reviewed_at: now,
    });
    insert(db, "campaign_history", {
      id: "ch1",
      campaign_id: "c1",
      to_state: "draft",
      changed_by: "u1",
      changed_at: now,
    });
    insert(db, "eligibility_check", {
      id: "e1",
      campaign_recipient_id: "cr1",
      phase: "build",
      eligible: 1,
      reasons_json: "[]",
      checks_json: "[]",
      rule_version: "eligibility-1",
      checked_at: now,
    });
    insert(db, "message_approval", {
      id: "a1",
      campaign_id: "c1",
      decision: "approve",
      approver_id: "u2",
      author_id: "u1",
      reasons_json: "[]",
      rule_version: "approval-rules-1",
      content_asset_id: "as1",
      content_version_no: 1,
      claims_json: "[]",
      decided_at: now,
    });
    insert(db, "send_attempt", {
      id: "sa1",
      message_id: "m1",
      attempt_no: 1,
      outcome: "sent",
      provider: "fake",
      recipient_domain: "example.org",
      started_at: now,
      finished_at: now,
    });
    insert(db, "delivery_event", {
      id: "de1",
      message_id: "m1",
      provider: "fake",
      provider_event_id: "pe1",
      kind: "delivered",
      occurred_at: now,
      recorded_at: now,
    });
    insert(db, "email_optout", {
      id: "o1",
      contact_id: "ct1",
      email_hash: "eh",
      kind: "unsubscribe",
      source: "link",
      recorded_at: now,
    });
    insert(db, "sender_identity", {
      id: "si1",
      version_no: 1,
      from_name: "Netspective",
      sending_subdomain: "mail.example.org",
      reply_to: "replies@example.org",
      postal_address: "1 Example Street, Example City",
      created_by: "u1",
      created_at: now,
    });
    insert(db, "sender_identity_check", {
      id: "sc1",
      identity_id: "si1",
      verified: 1,
      dkim_verified: 1,
      provider: "fake",
      checked_by: "u1",
      checked_at: now,
    });
    for (const [t, id] of Object.entries(APPEND_ONLY)) {
      fails(() => db.raw.prepare(`UPDATE ${t} SET id = id WHERE id = ?`).run(id), /./);
      fails(() => db.raw.prepare(`DELETE FROM ${t} WHERE id = ?`).run(id), /./);
    }
    insert(db, "content_claim_link", {
      version_id: "v1",
      statement_ref: "s1",
      claim_id: "cl1",
      claim_version_no: 1,
    });
    fails(() => db.raw.prepare("DELETE FROM content_claim_link").run(), /cannot be deleted/);
    insert(db, "message_approval_message", { approval_id: "a1", message_id: "m1", text_hash: "h" });
    fails(
      () => db.raw.prepare("UPDATE message_approval_message SET text_hash = 'x'").run(),
      /never changes/,
    );
  });
});

describe("content", () => {
  it("fixes what an opportunity is for and makes retired final", () => {
    const db = fresh();
    fails(() => update(db, "content_opportunity", "op1", { offer_id: "o2" }), /never changes/);
    fails(() => opportunity(db, "op2", { status: "published" }), /CHECK/);
    fails(() => opportunity(db, "op3", { substantive_point: "x".repeat(501) }), /CHECK/);
    update(db, "content_opportunity", "op1", { status: "retired", lock_no: 2 });
    fails(() => update(db, "content_opportunity", "op1", { lock_no: 3 }), /final/);
    fails(
      () =>
        insert(db, "content_opportunity_history", {
          id: "h9",
          opportunity_id: "op1",
          to_status: "retired",
          changed_by: "u1",
          changed_at: now,
        }),
      /CHECK/,
    );
  });
  it("needs a change reason after version 1 and an invocation for an assistant version", () => {
    const db = fresh();
    fails(() => version(db, "v2", { version_no: 2 }), /CHECK/);
    version(db, "v2", { version_no: 2, change_reason: "Tightened wording" });
    fails(
      () => version(db, "v3", { version_no: 3, change_reason: "Drafted", source: "assistant" }),
      /CHECK/,
    );
    fails(() => version(db, "v1b", { version_no: 1 }), /UNIQUE/);
  });
  it("never lets the author review their own version, and needs a reason to reject", () => {
    const db = fresh();
    const review = (over: Record<string, V>) =>
      insert(db, "content_review", {
        id: `r-${Math.random()}`,
        version_id: "v1",
        decision: "approved",
        findings_json: "[]",
        reviewer_id: "u2",
        author_id: "u1",
        reviewed_at: now,
        ...over,
      });
    fails(() => review({ reviewer_id: "u1" }), /CHECK/);
    fails(() => review({ decision: "rejected" }), /CHECK/);
    review({ decision: "rejected", reason: "Uses an uncovered claim" });
  });
});

describe("campaigns and messages", () => {
  it("fixes what a campaign sends and makes completed and cancelled final", () => {
    const db = fresh();
    fails(() => update(db, "campaign", "c1", { content_version_no: 2 }), /never changes/);
    update(db, "campaign", "c1", { state: "cancelled", lock_no: 2 });
    fails(() => update(db, "campaign", "c1", { lock_no: 3 }), /final/);
  });
  it("keeps one recipient per contact and fixes the reason", () => {
    const db = fresh();
    fails(() => recipient(db, "cr2"), /UNIQUE/);
    fails(
      () => update(db, "campaign_recipient", "cr1", { rationale_json: '{"x":1}' }),
      /never change/,
    );
    update(db, "campaign_recipient", "cr1", { state: "sent" });
  });
  it("is unique per recipient and message version, fixes content, and keeps provider ids unique", () => {
    const db = fresh();
    fails(() => message(db, "m2"), /UNIQUE/);
    message(db, "m2", { message_version: 2 });
    fails(() => update(db, "message", "m1", { subject: "Changed" }), /new version/);
    update(db, "message", "m1", {
      state: "sent",
      provider: "fake",
      provider_message_id: "p1",
      attempts: 1,
    });
    fails(
      () => update(db, "message", "m2", { provider: "fake", provider_message_id: "p1" }),
      /UNIQUE/,
    );
    fails(() => message(db, "m3", { message_version: 3, state: "mailed" }), /CHECK/);
  });
  it("never lets the author approve, and needs a reason to reject", () => {
    const db = fresh();
    const approval = (over: Record<string, V>) =>
      insert(db, "message_approval", {
        id: `a-${Math.random()}`,
        campaign_id: "c1",
        decision: "approve",
        approver_id: "u2",
        author_id: "u1",
        reasons_json: "[]",
        rule_version: "approval-rules-1",
        content_asset_id: "as1",
        content_version_no: 1,
        claims_json: "[]",
        decided_at: now,
        ...over,
      });
    fails(() => approval({ approver_id: "u1" }), /CHECK/);
    fails(() => approval({ decision: "reject" }), /CHECK/);
    approval({ decision: "reject", reason: "A personal line reads as tracking" });
  });
});

describe("delivery, tokens and policy", () => {
  it("deduplicates provider events and keeps one attempt number per message", () => {
    const db = fresh();
    const event = (id: string) =>
      insert(db, "delivery_event", {
        id,
        message_id: "m1",
        provider: "fake",
        provider_event_id: "pe1",
        kind: "delivered",
        occurred_at: now,
        recorded_at: now,
      });
    event("d1");
    fails(() => event("d2"), /UNIQUE/);
    insert(db, "send_attempt", {
      id: "x1",
      message_id: "m1",
      attempt_no: 1,
      outcome: "retryable",
      provider: "fake",
      recipient_domain: "example.org",
      started_at: now,
      finished_at: now,
    });
    fails(
      () =>
        insert(db, "send_attempt", {
          id: "x2",
          message_id: "m1",
          attempt_no: 1,
          outcome: "sent",
          provider: "fake",
          recipient_domain: "example.org",
          started_at: now,
          finished_at: now,
        }),
      /UNIQUE/,
    );
  });
  it("keeps one token per recipient, stores only its hash, and marks it used once", () => {
    const db = fresh();
    insert(db, "unsubscribe_token", {
      id: "t1",
      campaign_recipient_id: "cr1",
      token_hash: "hash1",
      issued_at: now,
    });
    fails(
      () =>
        insert(db, "unsubscribe_token", {
          id: "t2",
          campaign_recipient_id: "cr1",
          token_hash: "hash2",
          issued_at: now,
        }),
      /UNIQUE/,
    );
    fails(() => update(db, "unsubscribe_token", "t1", { used_at: now }), /CHECK/);
    update(db, "unsubscribe_token", "t1", { used_at: now, used_via: "link" });
    fails(() => update(db, "unsubscribe_token", "t1", { used_via: "one_click" }), /used once/);
  });
  it("needs a different approver for a policy version and fixes it once approved", () => {
    const db = fresh();
    const policy = (over: Record<string, V>) =>
      insert(db, "email_compliance_policy", {
        id: "p2",
        version_no: 2,
        covered_jurisdictions_json: '["US","CA"]',
        rules_json: "{}",
        rationale: "Add Canada after review",
        status: "proposed",
        proposed_by: "u1",
        proposed_at: now,
        ...over,
      });
    fails(() => policy({ status: "approved", approved_by: "u1", approved_at: now }), /CHECK/);
    policy({});
    update(db, "email_compliance_policy", "p2", {
      status: "approved",
      approved_by: "u2",
      approved_at: now,
    });
    fails(
      () => update(db, "email_compliance_policy", "p2", { rationale: "Changed rationale here" }),
      /never changes/,
    );
  });
});
