import type { FakeRule } from "@gtm/providers";
import { localDateOf } from "@gtm/domain";
import { loadConfig } from "../src/config/index.js";
import type { FactDto } from "../src/modules/qualification/views.js";
import { buildQualificationStack } from "../src/qualification-stack.js";
import { buildWorkshopsHarness, type WorkshopsHarnessOptions } from "./workshops-harness.js";
import { PEOPLE } from "./catalogue-harness.js";
import { offer6Findings, offer1Findings } from "./workshop-findings.js";

// A qualification stack on top of the workshops harness (feature 008 tests, task T023): the real services,
// a fake clock, the fake model and actors for each role. A held workshop with finalised findings is the
// starting point of every scenario. Synthetic data only.

export interface QualificationHarnessOptions extends WorkshopsHarnessOptions {
  /** Switch the assistant on (off by default, as in configuration). */
  qualificationAi?: boolean;
  qualificationCapMicros?: number;
  /** Replaces the funding signals read from feature 003 (context only). */
  fundingSignals?: Parameters<typeof buildQualificationStack>[0]["fundingSignals"];
}

export const SECOND_ADMIN = { userId: "admin-2", role: "administrator" } as const;

export function buildQualificationHarness(options: QualificationHarnessOptions = {}) {
  const llmRules: FakeRule[] = options.llmRules ?? [];
  const w = buildWorkshopsHarness({ ...options, llmRules });
  const base = loadConfig({
    NODE_ENV: "test",
    DATABASE_URL: "postgres://gtm:x@localhost:5432/gtm",
  });
  const config = {
    ...base,
    catalogue: { ...base.catalogue, businessTimeZone: w.businessTimeZone },
  };
  const stack = buildQualificationStack({
    db: w.db,
    config,
    gateway: w.gateway,
    accountRemaining: w.model.accountRemaining,
    ai: options.qualificationAi ?? false,
    ...(options.fundingSignals ? { fundingSignals: options.fundingSignals } : {}),
    ...(options.qualificationCapMicros !== undefined
      ? { capMicros: options.qualificationCapMicros }
      : {}),
  });

  const lead = () => w.lead();
  const operator = () => w.operator();
  const reader = () => w.reader();
  const admin = () => w.administrator();
  const admin2 = () => w.actor(SECOND_ADMIN);
  const today = () => localDateOf(w.now(), w.businessTimeZone);

  /** A held workshop with finalised findings. */
  const qualifiableWorkshop = async (offer: 1 | 6) => {
    const workshop = await w.heldWorkshop(offer);
    w.findings.save(w.operator(), workshop.id, {
      content: offer === 1 ? offer1Findings() : offer6Findings(),
    });
    w.findings.finalise(w.operator(), workshop.id, {});
    return workshop;
  };
  /** A qualification opened by the lead for a held workshop. */
  const open = async (offer: 1 | 6) => {
    const workshop = await qualifiableWorkshop(offer);
    const q = stack.qualifications.open(lead(), { workshopId: workshop.id });
    return { workshop, id: q.id, accountId: q.accountId };
  };

  const detail = (id: string) => stack.reader.detail(lead(), id);
  const fact = (id: string, dimension: string): FactDto => {
    const d = detail(id);
    return dimension === "budget_owner"
      ? d.fundingPath.budgetOwner
      : (d.facts.find((f) => f.dimension === dimension) as FactDto);
  };

  /** A note a person attests was said by someone at the buyer organisation, on a call. */
  const buyerNote = (qualificationId: string, over: Record<string, unknown> = {}) =>
    stack.evidence.add(lead(), qualificationId, {
      kind: "note",
      note: "The buyer lead said on the call that they decide on this budget",
      source: "call",
      statedByLabel: "Buyer lead",
      buyerSide: true,
      occurredOn: today(),
      ...over,
    });
  const publicNote = (qualificationId: string) =>
    stack.evidence.add(lead(), qualificationId, {
      kind: "note",
      note: "A published organisation chart lists this person as a director",
      source: "workshop",
      statedByLabel: "Public page",
      buyerSide: false,
      occurredOn: today(),
    });

  const PERSON = { name: "Pat Example", role: "Chief data officer" };
  /** Record then confirm a person fact (owner, economic_buyer, budget_owner, champion) on a buyer note. */
  const confirmPerson = (
    qualificationId: string,
    dimension: "owner" | "economic_buyer" | "budget_owner" | "champion",
    person: { name: string; role: string } = PERSON,
    over: { source?: string; evidenceId?: string } = {},
  ) => {
    const current = fact(qualificationId, dimension);
    const evidenceId = over.evidenceId ?? buyerNote(qualificationId).id;
    return stack.facts.confirm(lead(), current.id, {
      source: over.source ?? "call",
      occurredOn: today(),
      evidenceIds: [evidenceId],
      value: person,
      lockNo: current.lockNo,
      ...(current.status === "unknown" ? {} : { changeReason: "Confirmed again" }),
    });
  };
  /** Confirm the funding path, by default in a call. */
  const confirmFunding = (
    qualificationId: string,
    over: { source?: string; category?: string } = {},
  ) => {
    const current = fact(qualificationId, "funding_path");
    const evidence = buyerNote(qualificationId, over.source === "email" ? { source: "email" } : {});
    return stack.facts.confirm(lead(), current.id, {
      source: over.source ?? "call",
      occurredOn: today(),
      evidenceIds: [evidence.id],
      value: { category: over.category ?? "state_program_funds" },
      lockNo: current.lockNo,
      ...(current.status === "unknown" ? {} : { changeReason: "Confirmed again" }),
    });
  };

  const outbox = (type?: string) =>
    (
      w.db.raw
        .prepare(
          "SELECT type, payload FROM outbox_event WHERE (? IS NULL OR type = ?) ORDER BY rowid",
        )
        .all(type ?? null, type ?? null) as { type: string; payload: string }[]
    ).map((r) => ({ type: r.type, payload: JSON.parse(r.payload) as Record<string, unknown> }));
  const auditActions = (like: string) =>
    w.db.raw
      .prepare(
        "SELECT action, outcome, after_summary FROM audit_event WHERE action LIKE ? ORDER BY rowid",
      )
      .all(like) as { action: string; outcome: string; after_summary: string | null }[];

  return {
    ...w,
    ...stack,
    /** The qualification reader, named apart from the harness's own `reader` actor. */
    reader_: () => stack.reader,
    stack,
    config,
    llmRules,
    lead,
    operator,
    reader,
    admin,
    admin2,
    today,
    qualifiableWorkshop,
    open,
    detail,
    fact,
    buyerNote,
    publicNote,
    confirmPerson,
    confirmFunding,
    outbox,
    auditActions,
    PERSON,
    PEOPLE,
  };
}

export type QualificationHarness = ReturnType<typeof buildQualificationHarness>;
