import type { SqliteDatabase } from "@gtm/db";
import { ENGAGEMENT_CATEGORIES, ENGAGEMENT_KINDS, ENGAGEMENT_WEIGHTS_VERSION } from "@gtm/domain";
import { z } from "zod";
import { parseOrThrow } from "../../http/errors.js";
import {
  audited,
  CatalogueRefusal,
  requirePermission,
  type CatalogueActor,
} from "../../platform/catalogue.js";

// The engagement history of an account or a contact (feature 010, spec FR-010 to FR-014): newest first,
// filterable by category and kind, with the weights version. Read only; identifiers and codes only.

const Query = z
  .object({
    category: z.enum(ENGAGEMENT_CATEGORIES).optional(),
    kind: z.enum(ENGAGEMENT_KINDS as unknown as [string, ...string[]]).optional(),
  })
  .strict();

interface Row {
  id: string;
  account_id: string;
  contact_id: string | null;
  category: string;
  kind: string;
  strength: number;
  reliable: number;
  weights_version: string;
  source_type: string;
  source_ref: string;
  occurred_at: string;
}

export class EngagementHistoryService {
  constructor(private readonly db: SqliteDatabase) {}

  private list(actor: CatalogueActor, of: "account" | "contact", id: string, rawQuery: unknown) {
    return audited(this.db, actor, `engagement.${of}_history`, of, id, () => {
      requirePermission(actor, "engagement.read");
      const q = parseOrThrow(Query, rawQuery ?? {});
      const exists = this.db.raw.prepare(`SELECT 1 FROM ${of} WHERE id = ?`).get(id);
      if (!exists)
        throw new CatalogueRefusal(404, "Not found", [`${of}_not_found`], [], "Not found.");
      const rows = this.db.raw
        .prepare(
          `SELECT * FROM engagement_event WHERE ${of}_id = ?
             AND (? IS NULL OR category = ?) AND (? IS NULL OR kind = ?)
           ORDER BY occurred_at DESC, rowid DESC LIMIT 1000`,
        )
        .all(
          id,
          q.category ?? null,
          q.category ?? null,
          q.kind ?? null,
          q.kind ?? null,
        ) as unknown as Row[];
      return {
        weightsVersion: ENGAGEMENT_WEIGHTS_VERSION,
        items: rows.map((r) => ({
          id: r.id,
          accountId: r.account_id,
          contactId: r.contact_id,
          category: r.category,
          kind: r.kind,
          strength: r.strength,
          reliable: r.reliable === 1,
          weightsVersion: r.weights_version,
          source: { type: r.source_type, ref: r.source_ref },
          occurredAt: r.occurred_at,
        })),
      };
    });
  }

  ofAccount(actor: CatalogueActor, accountId: string, query: unknown) {
    return this.list(actor, "account", accountId, query);
  }

  ofContact(actor: CatalogueActor, contactId: string, query: unknown) {
    return this.list(actor, "contact", contactId, query);
  }
}
