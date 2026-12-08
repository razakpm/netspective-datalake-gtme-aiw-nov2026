import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect } from "vitest";
import { actorAs } from "../../../apps/api/test-support/content-http-flow.js";
import { FIXTURES } from "./corpus.js";
import type { AcceptanceStack, Reply } from "./stack.js";

// Shared steps for the scenarios, built from the synthetic organisations and the real routes. Nothing here
// decides anything: every outcome comes from the product.
export const SLUG_OFFER_5 = "ccda-to-fhir-mapping-decision-register";
export const OFFER_1_KEY = "sender-onboarding-friction-map";
export const OFFER_6_KEY = "pilot-input-trace-workshop";

export const ok = (res: Reply, expected?: number): Reply => {
  if (expected !== undefined) expect(res.status, res.body).toBe(expected);
  else expect(res.status, res.body).toBeLessThan(300);
  return res;
};

export const count = (stack: AcceptanceStack, table: string, where = "1=1"): number =>
  (stack.fx.db.raw.prepare(`SELECT count(*) c FROM ${table} WHERE ${where}`).get() as { c: number })
    .c;

export const advance = (stack: AcceptanceStack, ms: number): void => {
  stack.fx.clock.now = new Date(stack.fx.clock.now.getTime() + ms);
};

/** The synthetic organisations of docs/context/04-acceptance-scenarios.md, imported by CSV as an operator. */
export async function importOrganisations(stack: AcceptanceStack): Promise<void> {
  const res = await stack.fx.app.inject({
    method: "POST",
    url: "/api/v1/accounts/import",
    headers: {
      authorization: `Bearer ${(await stack.fx.makeUser("importer@example.org", ["gtm_operator"])).token}`,
      "content-type": "text/csv",
      "idempotency-key": "acceptance-import-padding-key",
    },
    payload: readFileSync(join(FIXTURES, "synthetic-orgs", "organisations.csv"), "utf8"),
  });
  expect(res.statusCode, res.body).toBeLessThan(300);
}

/** The recorded evidence of the synthetic organisations (observed, buyer-confirmed, derived), as stored by feature 002. */
export function seedEvidence(stack: AcceptanceStack): void {
  const evidence = JSON.parse(
    readFileSync(join(FIXTURES, "synthetic-orgs", "evidence.json"), "utf8"),
  ) as {
    account: string;
    topic: string;
    status: string;
    what: string;
    whereRef: string;
    observedAt: string;
  }[];
  let n = 0;
  for (const e of evidence) {
    const account = stack.fx.db.raw
      .prepare("SELECT account_id id FROM account_domain WHERE domain = ?")
      .get(e.account) as { id: string };
    stack.fx.db.raw
      .prepare(
        "INSERT INTO evidence_reference (id, account_id, topic, what, where_ref, observed_at, recorded_at, status) VALUES (?,?,?,?,?,?,?,?)",
      )
      .run(
        `acc-ev-${++n}`,
        account.id,
        e.topic,
        e.what,
        e.whereRef,
        e.observedAt,
        e.observedAt,
        e.status,
      );
  }
}

/** An approved notice version, so the public forms can be submitted. */
export function approveNotice(
  stack: AcceptanceStack,
  text = "We use your details to prepare the session and nothing else.",
): void {
  const notice = stack.fx.engagement.notices.create(
    actorAs(stack.fx, "campaign_approver", "notice-author"),
    {
      noticeText: text,
      consentText: "I agree to be contacted.",
    },
  );
  stack.fx.engagement.notices.approve(
    actorAs(stack.fx, "campaign_approver", "notice-approver"),
    notice.id,
  );
}

/** What a public submission gives back: the status, the body and a typed reader of the JSON. */
/** The fields the scenarios read from a public submission's answer. */
export interface PublicJson {
  requestId: string;
  download: { delivered: boolean };
}

export interface PublicReply {
  statusCode: number;
  body: string;
  json: <T = PublicJson>() => T;
}

/** A public form submission (the download or the intake), as a visitor. */
export async function submitPublic(
  stack: AcceptanceStack,
  slug: string,
  body: {
    kind: "download" | "intake";
    email: string;
    role: string;
    orgName: string;
    orgType: string;
    consent?: boolean;
    intake?: unknown;
  },
): Promise<PublicReply> {
  const form = (
    await stack.fx.app.inject({ method: "GET", url: `/api/v1/public/offers/${slug}/form` })
  ).json();
  advance(stack, 5000);
  return stack.fx.app.inject({
    method: "POST",
    url: `/api/v1/public/offers/${slug}/requests`,
    payload: {
      kind: body.kind,
      formToken: form.formToken,
      noticeVersionId: form.notice.versionId,
      consentToContact: body.consent ?? true,
      website: "",
      contact: { email: body.email, role: body.role, orgName: body.orgName, orgType: body.orgType },
      ...(body.intake ? { intake: body.intake } : {}),
    },
  });
}

/** The buyer's intake, the operator's link in the inbox, then the workshop (feature 007). */
export async function workshopFor(
  stack: AcceptanceStack,
  slug: string,
  domain: string,
  orgName: string,
  intake: unknown,
): Promise<{ id: string; accountId: string }> {
  const submitted = await submitPublic(stack, slug, {
    kind: "intake",
    email: `integration.lead@${domain}`,
    role: "Integration Lead",
    orgName,
    orgType: slug === OFFER_1_KEY ? "health_information_exchange" : "health_system",
    intake,
  });
  expect(submitted.statusCode, submitted.body).toBe(201);
  const requestId = submitted.json().requestId as string;
  ok(await stack.as("operator")("POST", `/offer-requests/${requestId}/review`, { action: "link" }));
  return ok(await stack.as("operator")("POST", "/workshops", { requestId })).json();
}

/** A business contact on an account, created through the real service (feature 002 rules apply). */
export function makeContact(
  stack: AcceptanceStack,
  email: string,
  accountId: string,
  role = "Integration Lead",
): { contactId: string; emailHash: string } {
  const r = stack.fx.db.transaction((tx) =>
    stack.fx.routing.contacts.findOrCreateByBusinessEmail(
      tx,
      {
        email,
        role,
        accountId,
        source: "first_party_form",
        basis: "b2b_legitimate_interest",
        documentedOrigin: "synthetic",
      },
      {
        actorId: "system",
        actorType: "system",
        correlationId: "acceptance",
        now: () => stack.fx.clock.now,
      },
    ),
  );
  if (!r.ok) throw new Error(`contact refused: ${r.code}`);
  stack.fx.db.raw
    .prepare(
      "UPDATE account_contact_relationship SET role_inferred = 'integration_lead' WHERE contact_id = ?",
    )
    .run(r.contactId);
  return { contactId: r.contactId, emailHash: r.emailHash };
}
