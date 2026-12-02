import type { LightMyRequestResponse } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Contract } from "../../test-support/openapi-contract.js";
import { buildIdentityFixture, type IdentityFixture } from "../../test-support/identity-fixture.js";
import { offer1Findings, offer6Findings } from "../../test-support/workshop-findings.js";
import { seedLinkedIntake } from "../../test-support/workshop-seed.js";

// Feature 008: real responses are validated against
// specs/008-qualification-paid-scope/contracts/qualification.openapi.yaml (tasks T032, T038, T045, T052,
// T058, T063, T075).
const contract = new Contract("qualification.openapi.yaml", "008-qualification-paid-scope");
let fx: IdentityFixture;
let t: { operator: string; lead: string; reader: string; admin: string; admin2: string };
let n = 0;
beforeEach(async () => {
  fx = await buildIdentityFixture();
  t = {
    operator: (await fx.makeUser("operator@example.org", ["gtm_operator"])).token,
    lead: (await fx.makeUser("lead@example.org", ["sales_service_lead"])).token,
    reader: (await fx.makeUser("reader@example.org", ["read_only_executive"])).token,
    admin: (await fx.makeUser("admin@example.org", ["administrator"])).token,
    admin2: (await fx.makeUser("admin2@example.org", ["administrator"])).token,
  };
});
afterEach(async () => {
  await fx.app.close();
});
type Method = "GET" | "POST" | "PUT" | "PATCH";
const call = (token: string, method: Method, url: string, payload?: unknown) =>
  fx.app.inject({
    method,
    url: `/api/v1${url}`,
    headers: {
      authorization: `Bearer ${token}`,
      "idempotency-key": `qualification-key-${++n}-padding`,
    },
    payload: payload as object | undefined,
  });
/** Operations whose real response was checked against the contract, for the all-operations check. */
const covered = new Set<string>();
const conforms = (path: string, method: string, res: LightMyRequestResponse) => {
  covered.add(`${method.toUpperCase()} ${path}`);
  expect(
    contract.check(path, method, res.statusCode, String(res.headers["content-type"]), res.json()),
    `${method} ${path} ${res.statusCode}: ${res.body.slice(0, 300)}`,
  ).toEqual([]);
};
const today = () => fx.clock.now.toISOString().slice(0, 10);

async function held(offer: 1 | 6) {
  const seeded = seedLinkedIntake(fx.db, offer);
  const made = (
    await call(t.operator, "POST", "/workshops", { requestId: seeded.requestId })
  ).json() as {
    id: string;
  };
  await call(t.operator, "POST", `/workshops/${made.id}/transition`, {
    action: "book",
    lockNo: 1,
    scheduledAt: fx.clock.now.toISOString(),
  });
  const res = await call(t.operator, "POST", `/workshops/${made.id}/transition`, {
    action: "hold",
    lockNo: 2,
  });
  expect(res.statusCode, res.body).toBe(200);
  const content = offer === 1 ? offer1Findings() : offer6Findings();
  await call(t.operator, "PUT", `/workshops/${made.id}/findings`, { content });
  await call(t.operator, "POST", `/workshops/${made.id}/findings/finalise`, {});
  return res.json() as { id: string; accountId: string };
}
type Detail = {
  id: string;
  accountId: string;
  facts: { id: string; dimension: string; lockNo: number }[];
  fundingPath: { budgetOwner: { id: string; lockNo: number } };
};
async function open(offer: 1 | 6): Promise<Detail> {
  const w = await held(offer);
  const res = await call(t.lead, "POST", "/qualifications", { workshopId: w.id });
  expect(res.statusCode, res.body).toBe(201);
  conforms("/qualifications", "post", res);
  return res.json() as Detail;
}
const readDetail = async (id: string): Promise<Detail> => {
  const res = await call(t.reader, "GET", `/qualifications/${id}`);
  expect(res.statusCode, res.body).toBe(200);
  conforms("/qualifications/{id}", "get", res);
  return res.json() as Detail;
};
async function confirmPerson(q: Detail, dimension: string, name = "Pat Example") {
  const d = await readDetail(q.id);
  const fact =
    dimension === "budget_owner"
      ? d.fundingPath.budgetOwner
      : d.facts.find((f) => f.dimension === dimension)!;
  const ev = await call(t.lead, "POST", `/qualifications/${q.id}/evidence`, {
    kind: "note",
    note: "The buyer lead said on the call that they decide on this budget",
    source: "call",
    statedByLabel: "Buyer lead",
    buyerSide: true,
    occurredOn: today(),
  });
  expect(ev.statusCode, ev.body).toBe(201);
  conforms("/qualifications/{id}/evidence", "post", ev);
  const res = await call(t.lead, "PATCH", `/qualification-facts/${fact.id}/confirm`, {
    source: "call",
    occurredOn: today(),
    evidenceIds: [(ev.json() as { id: string }).id],
    value: { name, role: "Chief data officer" },
    lockNo: fact.lockNo,
  });
  expect(res.statusCode, res.body).toBe(200);
  conforms("/qualification-facts/{id}/confirm", "patch", res);
  return res.json() as { id: string };
}
const scope = {
  formats: ["HL7 v2"],
  sources: ["Source system A"],
  senders: ["Sender A"],
  useCase: "Onboard senders faster",
  environment: "test environment",
};

describe("qualifications and facts", () => {
  it("opens, lists and reads a qualification", async () => {
    const q = await open(1);
    const list = await call(t.reader, "GET", "/qualifications");
    expect(list.statusCode).toBe(200);
    conforms("/qualifications", "get", list);
    expect(list.json().items).toHaveLength(1);
    const filtered = await call(
      t.reader,
      "GET",
      "/qualifications?sqlMet=false&outcome=none&offerId=offer-1",
    );
    expect(filtered.json().items).toHaveLength(1);
    await readDetail(q.id);
  });
  it("documents the open refusals", async () => {
    const w = await held(1);
    await call(t.lead, "POST", "/qualifications", { workshopId: w.id });
    const again = await call(t.lead, "POST", "/qualifications", { workshopId: w.id });
    expect(again.statusCode).toBe(409);
    conforms("/qualifications", "post", again);
    const unknown = await call(t.lead, "POST", "/qualifications", { workshopId: "nope" });
    expect(unknown.statusCode).toBe(404);
    conforms("/qualifications", "post", unknown);
    const bad = await call(t.lead, "POST", "/qualifications", {});
    expect(bad.statusCode).toBe(400);
    conforms("/qualifications", "post", bad);
    const forbidden = await call(t.operator, "POST", "/qualifications", { workshopId: w.id });
    expect(forbidden.statusCode).toBe(403);
    conforms("/qualifications", "post", forbidden);
    const missing = await call(t.reader, "GET", "/qualifications/nope");
    expect(missing.statusCode).toBe(404);
    conforms("/qualifications/{id}", "get", missing);
  });
  it("adds a problem statement and evidence, flags it, and records and confirms facts", async () => {
    const q = await open(1);
    const stmt = await call(t.lead, "POST", `/qualifications/${q.id}/problem-statements`, {
      statement: "Onboarding a new sender takes weeks of back and forth",
    });
    expect(stmt.statusCode, stmt.body).toBe(201);
    conforms("/qualifications/{id}/problem-statements", "post", stmt);
    const badStmt = await call(t.lead, "POST", `/qualifications/${q.id}/problem-statements`, {
      statement: "A fixed fee of $20,000 for onboarding",
    });
    expect(badStmt.statusCode).toBe(422);
    conforms("/qualifications/{id}/problem-statements", "post", badStmt);
    const flagged = await confirmPerson(q, "economic_buyer");
    const detail = await readDetail(q.id);
    const buyer = detail.facts.find((f) => f.dimension === "economic_buyer") as unknown as {
      evidence: { id: string }[];
      id: string;
      lockNo: number;
    };
    const flag = await call(
      t.lead,
      "POST",
      `/qualification-evidence/${buyer.evidence[0]!.id}/flags`,
      {
        reason: "A later call contradicted this",
      },
    );
    expect(flag.statusCode, flag.body).toBe(201);
    conforms("/qualification-evidence/{id}/flags", "post", flag);
    const noReason = await call(
      t.lead,
      "POST",
      `/qualification-evidence/${buyer.evidence[0]!.id}/flags`,
      {},
    );
    conforms("/qualification-evidence/{id}/flags", "post", noReason);
    const impact = detail.facts.find((f) => f.dimension === "impact")!;
    const note = await call(t.lead, "POST", `/qualifications/${q.id}/evidence`, {
      kind: "note",
      note: "The buyer lead said new senders wait weeks",
      source: "workshop",
      statedByLabel: "Buyer lead",
      buyerSide: true,
      occurredOn: today(),
    });
    const recorded = await call(t.lead, "PUT", `/qualification-facts/${impact.id}`, {
      status: "hypothesised",
      value: { text: "New senders wait weeks" },
      basis: "Said in the workshop",
      evidenceIds: [(note.json() as { id: string }).id],
      lockNo: impact.lockNo,
    });
    expect(recorded.statusCode, recorded.body).toBe(200);
    conforms("/qualification-facts/{id}", "put", recorded);
    const stale = await call(t.lead, "PUT", `/qualification-facts/${impact.id}`, {
      status: "unknown",
      changeReason: "Again",
      lockNo: impact.lockNo,
    });
    expect(stale.statusCode).toBe(409);
    conforms("/qualification-facts/{id}", "put", stale);
    const refused = await call(t.lead, "PATCH", `/qualification-facts/${impact.id}/confirm`, {
      lockNo: impact.lockNo + 1,
    });
    expect(refused.statusCode).toBe(422);
    conforms("/qualification-facts/{id}/confirm", "patch", refused);
    const forbidden = await call(t.operator, "PATCH", `/qualification-facts/${impact.id}/confirm`, {
      lockNo: 1,
    });
    expect(forbidden.statusCode).toBe(403);
    conforms("/qualification-facts/{id}/confirm", "patch", forbidden);
    const missing = await call(t.lead, "PUT", "/qualification-facts/nope", {
      status: "unknown",
      lockNo: 1,
    });
    expect(missing.statusCode).toBe(404);
    conforms("/qualification-facts/{id}", "put", missing);
    void flagged;
  });
});

describe("rules", () => {
  it("answers for an offer, lists, proposes and approves", async () => {
    const answer = await call(t.reader, "GET", "/sql-answer?offerId=offer-5");
    expect(answer.statusCode).toBe(200);
    expect(answer.json().never).toBe(true);
    conforms("/sql-answer", "get", answer);
    conforms("/sql-answer", "get", await call(t.reader, "GET", "/sql-answer?offerId=offer-1"));
    const noOffer = await call(t.reader, "GET", "/sql-answer");
    expect(noOffer.statusCode).toBe(400);
    conforms("/sql-answer", "get", noOffer);
    const unknown = await call(t.reader, "GET", "/sql-answer?offerId=nope");
    expect(unknown.statusCode).toBe(404);
    conforms("/sql-answer", "get", unknown);
    const list = await call(t.reader, "GET", "/sql-rules");
    expect(list.json().items[0]).toMatchObject({ versionNo: 1, status: "approved" });
    conforms("/sql-rules", "get", list);
    const content = { offers: { "offer-1": { conditions: ["economic_buyer_named_confirmed"] } } };
    const proposed = await call(t.lead, "POST", "/sql-rules", {
      content,
      rationale: "Offer 1 needs only the buyer",
    });
    expect(proposed.statusCode, proposed.body).toBe(201);
    conforms("/sql-rules", "post", proposed);
    const bad = await call(t.lead, "POST", "/sql-rules", {
      content: { offers: { "offer-5": { conditions: ["economic_buyer_named_confirmed"] } } },
      rationale: "Offer 5 should qualify",
    });
    expect(bad.statusCode).toBe(422);
    conforms("/sql-rules", "post", bad);
    const forbidden = await call(t.operator, "POST", "/sql-rules", {
      content,
      rationale: "Not allowed to propose",
    });
    expect(forbidden.statusCode).toBe(403);
    conforms("/sql-rules", "post", forbidden);
    const id = (proposed.json() as { id: string }).id;
    const approved = await call(t.admin, "POST", `/sql-rules/${id}/approve`);
    expect(approved.statusCode, approved.body).toBe(200);
    conforms("/sql-rules/{id}/approve", "post", approved);
    const again = await call(t.admin2, "POST", `/sql-rules/${id}/approve`);
    expect(again.statusCode).toBe(409);
    conforms("/sql-rules/{id}/approve", "post", again);
    const noRight = await call(t.lead, "POST", `/sql-rules/${id}/approve`);
    expect(noRight.statusCode).toBe(403);
    conforms("/sql-rules/{id}/approve", "post", noRight);
    const missing = await call(t.admin, "POST", "/sql-rules/nope/approve");
    expect(missing.statusCode).toBe(404);
    conforms("/sql-rules/{id}/approve", "post", missing);
  });
});

describe("scope requests", () => {
  it("creates, reads, lists, revises and withdraws a request", async () => {
    const q = await open(1);
    await confirmPerson(q, "economic_buyer");
    const refused = await call(t.lead, "POST", "/scope-requests", {
      qualificationId: q.id,
      engagementTypeKey: "sender_readiness_sprint",
      ...scope,
    });
    expect(refused.statusCode).toBe(422);
    conforms("/scope-requests", "post", refused);
    const d = await readDetail(q.id);
    const funding = d.facts.find((f) => f.dimension === "funding_path")!;
    const ev = await call(t.lead, "POST", `/qualifications/${q.id}/evidence`, {
      kind: "note",
      note: "The buyer lead said the state program funds cover this",
      source: "call",
      statedByLabel: "Buyer lead",
      buyerSide: true,
      occurredOn: today(),
    });
    await call(t.lead, "PATCH", `/qualification-facts/${funding.id}/confirm`, {
      source: "call",
      occurredOn: today(),
      evidenceIds: [(ev.json() as { id: string }).id],
      value: { category: "state_program_funds" },
      lockNo: funding.lockNo,
    });
    const created = await call(t.lead, "POST", "/scope-requests", {
      qualificationId: q.id,
      engagementTypeKey: "sender_readiness_sprint",
      ...scope,
    });
    expect(created.statusCode, created.body).toBe(201);
    conforms("/scope-requests", "post", created);
    const id = (created.json() as { id: string; lockNo: number }).id;
    const duplicate = await call(t.lead, "POST", "/scope-requests", {
      qualificationId: q.id,
      engagementTypeKey: "sender_readiness_sprint",
      ...scope,
    });
    expect(duplicate.statusCode).toBe(409);
    conforms("/scope-requests", "post", duplicate);
    const badScope = await call(t.lead, "POST", "/scope-requests", {
      qualificationId: q.id,
      engagementTypeKey: "sender_readiness_sprint",
      ...scope,
      price: 5,
    });
    expect(badScope.statusCode).toBe(422);
    const missingQ = await call(t.lead, "POST", "/scope-requests", {
      qualificationId: "nope",
      engagementTypeKey: "sender_readiness_sprint",
      ...scope,
    });
    expect(missingQ.statusCode).toBe(404);
    conforms("/scope-requests", "post", missingQ);
    const bad = await call(t.lead, "POST", "/scope-requests", {});
    expect(bad.statusCode).toBe(400);
    conforms("/scope-requests", "post", bad);
    const forbidden = await call(t.operator, "POST", "/scope-requests", {
      qualificationId: q.id,
      engagementTypeKey: "sender_readiness_sprint",
      ...scope,
    });
    expect(forbidden.statusCode).toBe(403);
    conforms("/scope-requests", "post", forbidden);
    const one = await call(t.reader, "GET", `/scope-requests/${id}`);
    conforms("/scope-requests/{id}", "get", one);
    const missing = await call(t.reader, "GET", "/scope-requests/nope");
    expect(missing.statusCode).toBe(404);
    conforms("/scope-requests/{id}", "get", missing);
    const list = await call(
      t.reader,
      "GET",
      `/scope-requests?qualificationId=${q.id}&state=requested`,
    );
    expect(list.json().items).toHaveLength(1);
    conforms("/scope-requests", "get", list);
    const revised = await call(t.lead, "POST", `/scope-requests/${id}/revisions`, {
      ...scope,
      sources: ["Source system A", "Source system B"],
      changeReason: "A second source was added",
      lockNo: 1,
    });
    expect(revised.statusCode, revised.body).toBe(201);
    conforms("/scope-requests/{id}/revisions", "post", revised);
    const stale = await call(t.lead, "POST", `/scope-requests/${id}/revisions`, {
      ...scope,
      changeReason: "Again",
      lockNo: 1,
    });
    expect(stale.statusCode).toBe(409);
    conforms("/scope-requests/{id}/revisions", "post", stale);
    const invalid = await call(t.lead, "POST", `/scope-requests/${id}/revisions`, {
      ...scope,
      useCase: "Includes a warranty",
      changeReason: "Wording",
      lockNo: 2,
    });
    expect(invalid.statusCode).toBe(422);
    conforms("/scope-requests/{id}/revisions", "post", invalid);
    const noBody = await call(t.lead, "POST", `/scope-requests/${id}/revisions`, {});
    expect(noBody.statusCode).toBe(400);
    conforms("/scope-requests/{id}/revisions", "post", noBody);
    const gone = await call(t.lead, "POST", "/scope-requests/nope/revisions", {
      ...scope,
      changeReason: "Again",
      lockNo: 1,
    });
    expect(gone.statusCode).toBe(404);
    conforms("/scope-requests/{id}/revisions", "post", gone);
    const withdrawn = await call(t.lead, "POST", `/scope-requests/${id}/withdraw`, {
      reason: "The buyer changed plans",
      lockNo: 2,
    });
    expect(withdrawn.statusCode, withdrawn.body).toBe(200);
    conforms("/scope-requests/{id}/withdraw", "post", withdrawn);
    const twice = await call(t.lead, "POST", `/scope-requests/${id}/withdraw`, {
      reason: "Again please",
      lockNo: 3,
    });
    expect(twice.statusCode).toBe(409);
    conforms("/scope-requests/{id}/withdraw", "post", twice);
    const wBad = await call(t.lead, "POST", `/scope-requests/${id}/withdraw`, {});
    expect(wBad.statusCode).toBe(400);
    conforms("/scope-requests/{id}/withdraw", "post", wBad);
    const wForbidden = await call(t.operator, "POST", `/scope-requests/${id}/withdraw`, {
      reason: "No right",
      lockNo: 3,
    });
    expect(wForbidden.statusCode).toBe(403);
    conforms("/scope-requests/{id}/withdraw", "post", wForbidden);
    const wMissing = await call(t.lead, "POST", "/scope-requests/nope/withdraw", {
      reason: "No such",
      lockNo: 1,
    });
    expect(wMissing.statusCode).toBe(404);
    conforms("/scope-requests/{id}/withdraw", "post", wMissing);
  });
});

describe("outcomes and scoping calls", () => {
  it("records an outcome and a scoping call and lists the due items", async () => {
    const q = await open(6);
    const due = await call(t.reader, "GET", "/scoping-calls/due");
    expect(due.statusCode).toBe(200);
    expect(due.json().items).toHaveLength(1);
    conforms("/scoping-calls/due", "get", due);
    const refused = await call(t.lead, "POST", `/qualifications/${q.id}/outcomes`, {
      outcome: "qualified",
    });
    expect(refused.statusCode).toBe(422);
    conforms("/qualifications/{id}/outcomes", "post", refused);
    const bad = await call(t.lead, "POST", `/qualifications/${q.id}/outcomes`, {});
    expect(bad.statusCode).toBe(400);
    conforms("/qualifications/{id}/outcomes", "post", bad);
    const forbidden = await call(t.operator, "POST", `/qualifications/${q.id}/outcomes`, {
      outcome: "defer",
      reasonKey: "no_response",
    });
    expect(forbidden.statusCode).toBe(403);
    conforms("/qualifications/{id}/outcomes", "post", forbidden);
    const missing = await call(t.lead, "POST", "/qualifications/nope/outcomes", {
      outcome: "defer",
      reasonKey: "no_response",
    });
    expect(missing.statusCode).toBe(404);
    conforms("/qualifications/{id}/outcomes", "post", missing);
    const recorded = await call(t.lead, "POST", `/qualifications/${q.id}/outcomes`, {
      outcome: "defer",
      reasonKey: "timing_not_established",
      revisitOn: "2027-06-01",
    });
    expect(recorded.statusCode, recorded.body).toBe(201);
    conforms("/qualifications/{id}/outcomes", "post", recorded);
    const call2 = await call(t.lead, "POST", `/qualifications/${q.id}/scoping-calls`, {
      calledOn: today(),
      attendees: "Lead, buyer lead",
      note: "Agreed to scope one use case",
    });
    expect(call2.statusCode, call2.body).toBe(201);
    conforms("/qualifications/{id}/scoping-calls", "post", call2);
    for (const body of [{}, { calledOn: "2020-01-01", attendees: "Lead" }]) {
      const res = await call(t.lead, "POST", `/qualifications/${q.id}/scoping-calls`, body);
      conforms("/qualifications/{id}/scoping-calls", "post", res);
    }
    const forbiddenCall = await call(t.operator, "POST", `/qualifications/${q.id}/scoping-calls`, {
      calledOn: today(),
      attendees: "Lead",
    });
    conforms("/qualifications/{id}/scoping-calls", "post", forbiddenCall);
    const missingCall = await call(t.lead, "POST", "/qualifications/nope/scoping-calls", {
      calledOn: today(),
      attendees: "Lead",
    });
    expect(missingCall.statusCode).toBe(404);
    conforms("/qualifications/{id}/scoping-calls", "post", missingCall);
    const none = await call(t.reader, "GET", "/scoping-calls/due");
    expect(none.json().items).toEqual([]);
    const forbiddenDue = await call(
      fx.tokenFor ? await fx.tokenFor("nobody", "nobody@example.org") : "",
      "GET",
      "/scoping-calls/due",
    );
    expect([401, 403]).toContain(forbiddenDue.statusCode);
  });
});

describe("the assistant", () => {
  it("requests, lists, accepts and dismisses a draft", async () => {
    const q = await open(1);
    fx.workshopRules.push({
      task: "synthesis",
      whenTextIncludes: [q.id],
      repeat: true,
      respond: {
        entityIds: { qualificationId: q.id, accountId: q.accountId },
        verdict: "defer",
        proposedFacts: [
          {
            dimension: "impact",
            status: "hypothesised",
            value: { text: "New senders wait weeks at rejection review" },
            evidenceIds: [],
            contradictoryEvidenceIds: [],
            noteQuotes: ["new senders wait weeks for it"],
            basis: "Said on the call",
          },
          {
            dimension: "urgency",
            status: "hypothesised",
            value: { text: "A deadline this quarter" },
            evidenceIds: [],
            contradictoryEvidenceIds: [],
            noteQuotes: ["The delay is at rejection review and new senders wait weeks for it"],
            basis: "Said on the call",
          },
        ],
        confirmedFactIds: [],
        inferences: [],
        unknowns: ["Who owns the pilot"],
        confidence: "low",
        rationale: "Little is confirmed.",
        reviewStatus: "unreviewed",
      },
    });
    const notes =
      "The delay is at rejection review and new senders wait weeks for it. Nobody named the owner.";
    const draft = await call(t.lead, "POST", "/qualification-assessments", {
      qualificationId: q.id,
      notes,
    });
    expect(draft.statusCode, draft.body).toBe(201);
    conforms("/qualification-assessments", "post", draft);
    const id = (draft.json() as { id: string }).id;
    const list = await call(t.reader, "GET", `/qualifications/${q.id}/assessments`);
    expect(list.json().items).toHaveLength(1);
    conforms("/qualifications/{id}/assessments", "get", list);
    const missingList = await call(t.reader, "GET", "/qualifications/nope/assessments");
    expect(missingList.statusCode).toBe(404);
    conforms("/qualifications/{id}/assessments", "get", missingList);
    const bad = await call(t.lead, "POST", "/qualification-assessments", {});
    expect(bad.statusCode).toBe(400);
    conforms("/qualification-assessments", "post", bad);
    const forbidden = await call(t.operator, "POST", "/qualification-assessments", {
      qualificationId: q.id,
    });
    expect(forbidden.statusCode).toBe(403);
    conforms("/qualification-assessments", "post", forbidden);
    const phi = await call(t.lead, "POST", "/qualification-assessments", {
      qualificationId: q.id,
      notes: "Patient: Jordan Testcase, MRN: 00123456, admitted for observation.",
    });
    expect(phi.statusCode).toBe(422);
    conforms("/qualification-assessments", "post", phi);
    fx.workshopRules.length = 0;
    const off = await call(t.lead, "POST", "/qualification-assessments", {
      qualificationId: q.id,
      notes,
    });
    expect(off.statusCode).toBe(503);
    conforms("/qualification-assessments", "post", off);
    const accepted = await call(t.lead, "POST", `/qualification-assessments/${id}/accept`, {
      dimensions: ["impact"],
    });
    expect(accepted.statusCode, accepted.body).toBe(200);
    conforms("/qualification-assessments/{id}/accept", "post", accepted);
    const again = await call(t.lead, "POST", `/qualification-assessments/${id}/accept`, {
      dimensions: ["urgency"],
    });
    expect(again.statusCode).toBe(409);
    conforms("/qualification-assessments/{id}/accept", "post", again);
    const noBody = await call(t.lead, "POST", `/qualification-assessments/${id}/accept`, {});
    expect(noBody.statusCode).toBe(400);
    conforms("/qualification-assessments/{id}/accept", "post", noBody);
    const noRight = await call(t.operator, "POST", `/qualification-assessments/${id}/accept`, {
      dimensions: ["impact"],
    });
    conforms("/qualification-assessments/{id}/accept", "post", noRight);
    const gone = await call(t.lead, "POST", "/qualification-assessments/nope/accept", {
      dimensions: ["impact"],
    });
    expect(gone.statusCode).toBe(404);
    conforms("/qualification-assessments/{id}/accept", "post", gone);
    const dismissed = await call(t.lead, "POST", `/qualification-assessments/${id}/dismiss`);
    expect(dismissed.statusCode).toBe(409);
    conforms("/qualification-assessments/{id}/dismiss", "post", dismissed);
    const dMissing = await call(t.lead, "POST", "/qualification-assessments/nope/dismiss");
    expect(dMissing.statusCode).toBe(404);
    conforms("/qualification-assessments/{id}/dismiss", "post", dMissing);
    const dForbidden = await call(t.operator, "POST", `/qualification-assessments/${id}/dismiss`);
    conforms("/qualification-assessments/{id}/dismiss", "post", dForbidden);
  });
  it("dismisses a fresh draft", async () => {
    const q = await open(1);
    fx.workshopRules.push({
      task: "synthesis",
      whenTextIncludes: [q.id],
      repeat: true,
      respond: {
        entityIds: { qualificationId: q.id, accountId: q.accountId },
        verdict: "defer",
        proposedFacts: [],
        confirmedFactIds: [],
        inferences: [],
        unknowns: [],
        confidence: "low",
        rationale: "Nothing to propose.",
        reviewStatus: "unreviewed",
      },
    });
    const draft = await call(t.lead, "POST", "/qualification-assessments", {
      qualificationId: q.id,
    });
    const id = (draft.json() as { id: string }).id;
    const dismissed = await call(t.lead, "POST", `/qualification-assessments/${id}/dismiss`);
    expect(dismissed.statusCode, dismissed.body).toBe(200);
    conforms("/qualification-assessments/{id}/dismiss", "post", dismissed);
  });
});

describe("every operation in the contract has a test (T075)", () => {
  it("lists the operations and finds a conforming response for each", () => {
    // Runs after the describes above in file order; the set is filled by `conforms`.
    const operations: string[] = [];
    for (const [path, item] of Object.entries(
      (
        contract as unknown as {
          doc: { paths: Record<string, Record<string, { operationId?: string }>> };
        }
      ).doc.paths,
    )) {
      for (const [method, op] of Object.entries(item)) {
        if (op && typeof op === "object" && op.operationId)
          operations.push(`${method.toUpperCase()} ${path}`);
      }
    }
    expect(operations).toHaveLength(24);
    expect(operations.filter((o) => !covered.has(o))).toEqual([]);
  });
});
