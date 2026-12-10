import type { SqliteDatabase } from "@gtm/db";
import { v7 as uuidv7 } from "uuid";
import { HttpError } from "../../http/errors.js";
import { recordAudit } from "../audit/index.js";

// Contact-conflict decisions (feature 002 FR-015, task T090). Accepting applies the proposed values: a new
// title on the existing relationship, or a new relationship at the other account. Rejecting keeps the
// record as it is. Both need a reason and are audited; a decided item never changes again.

interface ConflictItem {
  id: string;
  kind: "merge_candidate" | "contact_conflict";
  subject_a: string;
  subject_b: string | null;
  reason_codes: string;
  score: number | null;
  pair_key: string;
  attribute_fingerprint: string;
  state: "open" | "merged" | "rejected" | "accepted";
  proposed_at: string;
  decided_by: string | null;
  decided_at: string | null;
  decision_reason: string | null;
  proposed_values: string | null;
}

interface Proposed {
  accountId: string;
  relationshipId: string | null;
  title: string | null;
  department: string | null;
}

export class ContactConflictResolver {
  constructor(
    private readonly db: SqliteDatabase,
    private readonly now: () => Date = () => new Date(),
  ) {}

  decide(
    itemId: string,
    input: { decision: "accept" | "reject"; reason: string },
    actor: { userId: string; correlationId: string | null },
  ): ConflictItem {
    return this.db.transaction((tx) => {
      const item = tx.prepare("SELECT * FROM review_item WHERE id = ?").get(itemId) as
        ConflictItem | undefined;
      if (!item || item.kind !== "contact_conflict") throw new HttpError(404, "Not found");
      if (item.state !== "open") throw new HttpError(409, "Already decided");
      const proposed = JSON.parse(item.proposed_values ?? "{}") as Proposed;
      const at = this.now().toISOString();
      let before: Record<string, unknown> | undefined;
      if (input.decision === "accept") {
        const rel = proposed.relationshipId
          ? (tx
              .prepare(
                "SELECT id, title_stated, department FROM account_contact_relationship WHERE id = ? AND ended_at IS NULL",
              )
              .get(proposed.relationshipId) as
              { id: string; title_stated: string | null; department: string | null } | undefined)
          : undefined;
        if (rel) {
          before = { titleChanged: rel.title_stated !== proposed.title };
          tx.prepare(
            "UPDATE account_contact_relationship SET title_stated = ?, department = ? WHERE id = ?",
          ).run(proposed.title, proposed.department, rel.id);
        } else {
          const active = tx
            .prepare(
              "SELECT 1 AS x FROM account_contact_relationship WHERE contact_id = ? AND account_id = ? AND ended_at IS NULL",
            )
            .get(item.subject_a, proposed.accountId);
          if (!active) {
            tx.prepare(
              `INSERT INTO account_contact_relationship (id, account_id, contact_id, title_stated, department, started_at)
               VALUES (?,?,?,?,?,?)`,
            ).run(
              uuidv7(),
              proposed.accountId,
              item.subject_a,
              proposed.title,
              proposed.department,
              at,
            );
          }
        }
      }
      tx.prepare(
        "UPDATE review_item SET state = ?, decided_by = ?, decided_at = ?, decision_reason = ? WHERE id = ?",
      ).run(
        input.decision === "accept" ? "accepted" : "rejected",
        actor.userId,
        at,
        input.reason,
        itemId,
      );
      recordAudit(
        tx,
        {
          actorId: actor.userId,
          actorType: "human",
          action: "contact.conflict.resolve",
          entityType: "review_item",
          entityId: itemId,
          outcome: "success",
          ...(before ? { before } : {}),
          after: { decision: input.decision, contact_id: item.subject_a },
          correlationId: actor.correlationId,
        },
        this.now,
      );
      return tx
        .prepare("SELECT * FROM review_item WHERE id = ?")
        .get(itemId) as unknown as ConflictItem;
    });
  }
}
