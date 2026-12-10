import { createHash } from "node:crypto";
import type { Tx } from "@gtm/db";
import {
  guardValue,
  keyedEmailHash,
  normaliseName,
  toContactIdentifiedPayload,
  validateContactRow,
  type CsvRow,
  type RawContactRow,
  type ValidContactRow,
} from "@gtm/domain";
import { v7 as uuidv7 } from "uuid";
import { writeOutbox } from "../../platform/events/outbox.js";
import type { ImportContext, RowOutcome, RowProcessor } from "../../platform/imports/service.js";
import { recordAudit } from "../audit/index.js";
import { activeConfigValues, insertContactSource } from "./repository.js";

// Contact import (feature 002 US2, spec FR-011 to FR-018, FR-049, task T090). One row = one savepoint (the
// shared runner). A person already on file is never duplicated: a differing title or account is reported
// as a conflict and queued for review, and the stored record stays unchanged until someone decides. An
// unchanged row writes nothing. A person erased on request is blocked by the erasure marker.

export const CONTACT_CSV = {
  required: ["business_email", "account", "source", "basis"],
  optional: ["name", "title", "department", "profile_url", "documented_origin"],
} as const;

interface ContactMatch {
  id: string;
}

/** The live account a row names: by id, by an unshared web domain, or by exact (normalised) name. */
export function resolveAccount(tx: Tx, ref: string): string | null {
  const byId = tx
    .prepare("SELECT id FROM account WHERE id = ? AND merged_into IS NULL")
    .get(ref) as { id: string } | undefined;
  if (byId) return byId.id;
  const byDomain = tx
    .prepare(
      `SELECT DISTINCT a.id FROM account_domain d JOIN account a ON a.id = d.account_id
       WHERE d.domain = ? AND d.is_shared = 0 AND a.merged_into IS NULL`,
    )
    .all(ref.trim().toLowerCase()) as { id: string }[];
  if (byDomain.length === 1) return byDomain[0]!.id;
  if (byDomain.length > 1) return null;
  const byName = tx
    .prepare("SELECT id FROM account WHERE name_normalised = ? AND merged_into IS NULL")
    .all(normaliseName(ref)) as { id: string }[];
  return byName.length === 1 ? byName[0]!.id : null;
}

function findContact(tx: Tx, row: ValidContactRow, accountId: string): ContactMatch | undefined {
  if (row.email !== null) {
    return tx
      .prepare("SELECT id FROM contact WHERE business_email = ? AND erased_at IS NULL")
      .get(row.email) as ContactMatch | undefined;
  }
  // No email: name plus account identifies the person (FR-015).
  return tx
    .prepare(
      `SELECT c.id FROM contact c JOIN account_contact_relationship r ON r.contact_id = c.id
       WHERE r.account_id = ? AND r.ended_at IS NULL AND c.erased_at IS NULL
         AND lower(c.full_name) = lower(?) ORDER BY c.id LIMIT 1`,
    )
    .get(accountId, row.name) as ContactMatch | undefined;
}

const fingerprint = (values: unknown) =>
  createHash("sha256").update(JSON.stringify(values)).digest("hex");

/** Queue a contact conflict unless the same proposal is already open or was rejected before. */
function queueConflict(
  tx: Tx,
  input: {
    contactId: string;
    accountId: string;
    relationshipId: string | null;
    title: string | null;
    department: string | null;
    reason: "title_differs" | "account_differs";
  },
  now: () => Date,
): string {
  const proposed = {
    accountId: input.accountId,
    relationshipId: input.relationshipId,
    title: input.title,
    department: input.department,
  };
  const pair = `contact:${input.contactId}:${input.accountId}`;
  const print = fingerprint(proposed);
  const previous = tx
    .prepare(
      "SELECT state, attribute_fingerprint FROM review_item WHERE kind = 'contact_conflict' AND pair_key = ?",
    )
    .all(pair) as { state: string; attribute_fingerprint: string }[];
  if (previous.some((p) => p.state === "open")) return "conflict_open";
  if (previous.some((p) => p.state === "rejected" && p.attribute_fingerprint === print))
    return "conflict_rejected_before";
  tx.prepare(
    `INSERT INTO review_item (id, kind, subject_a, subject_b, reason_codes, score, pair_key,
       attribute_fingerprint, state, proposed_at, proposed_values)
     VALUES (?,?,?,?,?,NULL,?,?,'open',?,?)`,
  ).run(
    uuidv7(),
    "contact_conflict",
    input.contactId,
    input.accountId,
    JSON.stringify([input.reason]),
    pair,
    print,
    now().toISOString(),
    JSON.stringify(proposed),
  );
  return input.reason;
}

function latestSource(tx: Tx, contactId: string): { source: string; basis: string } | undefined {
  return tx
    .prepare(
      "SELECT source, basis FROM contact_source WHERE contact_id = ? ORDER BY recorded_at DESC, rowid DESC LIMIT 1",
    )
    .get(contactId) as { source: string; basis: string } | undefined;
}

export function makeContactRowProcessor(settings: { hashKey: string }): RowProcessor {
  return (tx: Tx, csvRow: CsvRow, ctx: ImportContext): RowOutcome => {
    const rowNumber = csvRow.rowNumber;
    const reject = (...reasonCodes: string[]): RowOutcome => ({
      rowNumber,
      outcome: "rejected",
      reasonCodes,
    });

    // The PHI boundary first: a PHI-like row is rejected and none of its content is kept (FR-018).
    const guard = guardValue(csvRow.values);
    if (guard.decision !== "allow") return reject(...guard.rule_ids.map((id) => `phi_guard:${id}`));

    const result = validateContactRow(csvRow.values as RawContactRow, {
      sources: new Set(activeConfigValues(tx, "contact_source")),
      bases: new Set(activeConfigValues(tx, "permitted_basis")),
      personalDomains: new Set(activeConfigValues(tx, "personal_domain")),
    });
    if (!result.ok) return reject(...result.reasons);
    const row = result.value;

    const accountId = resolveAccount(tx, row.accountRef);
    if (accountId === null) return reject("unknown_account");

    const emailHash = row.email === null ? null : keyedEmailHash(row.email, settings.hashKey);
    if (
      emailHash !== null &&
      tx
        .prepare(
          "SELECT 1 AS x FROM suppression_record WHERE email_hash = ? AND action = 'erase_marker'",
        )
        .get(emailHash)
    ) {
      return reject("erased_contact");
    }

    const at = ctx.now().toISOString();
    const existing = findContact(tx, row, accountId);
    if (!existing) {
      const id = uuidv7();
      tx.prepare(
        `INSERT INTO contact (id, full_name, business_email, email_hash, profile_url, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?)`,
      ).run(id, row.name, row.email, emailHash, row.profileUrl, at, at);
      insertContactSource(tx, {
        id: uuidv7(),
        contactId: id,
        source: row.source,
        basis: row.basis,
        documentedOrigin: row.documentedOrigin,
        recordedBy: ctx.actorId,
        recordedAt: at,
      });
      tx.prepare(
        `INSERT INTO account_contact_relationship (id, account_id, contact_id, title_stated, department, started_at)
         VALUES (?,?,?,?,?,?)`,
      ).run(uuidv7(), accountId, id, row.title, row.department, at);
      recordAudit(
        tx,
        {
          actorId: ctx.actorId,
          actorType: "human",
          action: "contact.import",
          entityType: "contact",
          entityId: id,
          outcome: "success",
          after: { source: row.source, basis: row.basis, account_id: accountId },
          correlationId: ctx.correlationId,
        },
        ctx.now,
      );
      writeOutbox(
        tx,
        {
          type: "contact.identified",
          actor: { id: ctx.actorId, type: "human" },
          correlation_id: ctx.correlationId,
          causation_id: null,
          idempotency_key: null,
          payload: toContactIdentifiedPayload({
            contact_id: id,
            account_id: accountId,
            source: row.source,
          }),
          provenance: { source: "csv_import" },
        },
        ctx.now,
      );
      return { rowNumber, outcome: "created", reasonCodes: [], entityId: id };
    }

    const rel = tx
      .prepare(
        `SELECT id, title_stated, department FROM account_contact_relationship
         WHERE contact_id = ? AND account_id = ? AND ended_at IS NULL`,
      )
      .get(existing.id, accountId) as
      { id: string; title_stated: string | null; department: string | null } | undefined;
    if (!rel || rel.title_stated !== row.title || rel.department !== row.department) {
      const code = queueConflict(
        tx,
        {
          contactId: existing.id,
          accountId,
          relationshipId: rel?.id ?? null,
          title: row.title,
          department: row.department,
          reason: rel ? "title_differs" : "account_differs",
        },
        ctx.now,
      );
      return {
        rowNumber,
        outcome: "conflict",
        reasonCodes: [code],
        entityId: null,
        matchedId: existing.id,
      };
    }

    // Same person, same relationship: only a changed source or basis is an update (audited, FR-017).
    const current = latestSource(tx, existing.id);
    if (current && current.source === row.source && current.basis === row.basis) {
      return { rowNumber, outcome: "unchanged", reasonCodes: [], entityId: existing.id };
    }
    insertContactSource(tx, {
      id: uuidv7(),
      contactId: existing.id,
      source: row.source,
      basis: row.basis,
      documentedOrigin: row.documentedOrigin,
      recordedBy: ctx.actorId,
      recordedAt: at,
    });
    recordAudit(
      tx,
      {
        actorId: ctx.actorId,
        actorType: "human",
        action: "contact.update",
        entityType: "contact",
        entityId: existing.id,
        outcome: "success",
        ...(current ? { before: { source: current.source, basis: current.basis } } : {}),
        after: { source: row.source, basis: row.basis },
        correlationId: ctx.correlationId,
      },
      ctx.now,
    );
    return {
      rowNumber,
      outcome: "updated",
      reasonCodes: ["source_changed"],
      entityId: existing.id,
    };
  };
}
