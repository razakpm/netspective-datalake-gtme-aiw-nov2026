import type { SqliteDatabase } from "@gtm/db";
import { z } from "zod";
import { parseOrThrow } from "../../http/errors.js";
import {
  auditedAsync,
  audited,
  CatalogueRefusal,
  nowOf,
  requirePermission,
  type CatalogueActor,
} from "../../platform/catalogue.js";
import { getAccount, listActiveAccountIds } from "../accounts/index.js";
import { recordAudit } from "../audit/index.js";
import type { IntentActions } from "./actions.js";
import type { IntentEvaluator } from "./evaluate.js";
import type { IntentWatcher } from "./watcher.js";

// Evaluations a person asks for (feature 011, research R-11): one account now (`intent.decide`), or every account
// without an assessment (or all of them) queued for the watcher's next tick (administrator only). Queuing is safe
// to repeat: an account already pending stays one entry.

const AllBody = z.object({ all: z.boolean().optional() }).strict();

export class IntentRequests {
  constructor(
    private readonly db: SqliteDatabase,
    private readonly evaluator: Pick<IntentEvaluator, "evaluate">,
    private readonly actions: IntentActions,
    private readonly watcher: Pick<IntentWatcher, "queue">,
  ) {}

  evaluateAccount(actor: CatalogueActor, accountId: string) {
    return auditedAsync(this.db, actor, "intent.evaluate", "account", accountId, async () => {
      requirePermission(actor, "intent.decide");
      if (!getAccount(this.db.raw, accountId))
        throw new CatalogueRefusal(404, "Account not found", ["account_not_found"]);
      await this.evaluator.evaluate(accountId, {
        trigger: "request",
        actor: {
          userId: actor.userId,
          actorType: actor.actorType,
          correlationId: actor.correlationId,
        },
        now: nowOf(actor),
      });
      return this.actions.currentOf(this.db.raw, accountId);
    });
  }

  /** Queue every account without an assessment, or all with `all` (administrator only). */
  evaluateAll(actor: CatalogueActor, raw: unknown) {
    return audited(this.db, actor, "intent.evaluate_all", "account", null, () => {
      requirePermission(actor, "intent.decide");
      if (!actor.permissions.includes("users.manage"))
        throw new CatalogueRefusal(
          403,
          "Not permitted",
          ["administrator_required"],
          [],
          "Only an administrator can do this.",
        );
      const body = parseOrThrow(AllBody, raw ?? {});
      return this.db.transaction((tx) => {
        const at = nowOf(actor).toISOString();
        const assessed = new Set(
          (
            tx.prepare("SELECT DISTINCT account_id FROM intent_assessment").all() as {
              account_id: string;
            }[]
          ).map((r) => r.account_id),
        );
        const ids = listActiveAccountIds(tx).filter((id) => body.all === true || !assessed.has(id));
        for (const id of ids) this.watcher.queue(tx, id, "request", "1970-01-01T00:00:00.000Z");
        recordAudit(
          tx,
          {
            actorId: actor.userId,
            actorType: actor.actorType,
            action: "intent.evaluate_all",
            entityType: "account",
            entityId: null,
            outcome: "success",
            after: { queued: ids.length, all: body.all === true },
            correlationId: actor.correlationId,
          },
          () => nowOf(actor),
        );
        void at;
        return { queued: ids.length };
      });
    });
  }
}
