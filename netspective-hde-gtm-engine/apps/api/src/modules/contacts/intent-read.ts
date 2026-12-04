import type { Tx } from "@gtm/db";

// Read-only contact facts for the intent module (feature 011). Identifiers and role codes only. No permission
// check.

/** The account's current contacts (relationship not ended), with the stated or confirmed role code. */
export function contactsOfAccount(
  tx: Tx,
  accountId: string,
): { contactId: string; role: string | null; authorityConfirmed: boolean }[] {
  return (
    tx
      .prepare(
        `SELECT contact_id, role_confirmed, role_inferred, authority_status FROM account_contact_relationship
         WHERE account_id = ? AND ended_at IS NULL ORDER BY started_at, contact_id`,
      )
      .all(accountId) as {
      contact_id: string;
      role_confirmed: string | null;
      role_inferred: string | null;
      authority_status: string;
    }[]
  ).map((r) => ({
    contactId: r.contact_id,
    role: r.role_confirmed ?? r.role_inferred,
    authorityConfirmed: r.authority_status === "confirmed",
  }));
}
