import { PageShell } from "../../../components/shell/PageShell.js";
import { requirePermission } from "../../../lib/authz.js";
import { ImportForm } from "../../accounts/import/import-form.js";

// Contact import (feature 002 T090, T099).
export default async function ContactImportPage() {
  const access = await requirePermission("contacts.import");
  if (access.forbidden)
    return (
      <PageShell title="Forbidden" purpose="You do not have permission to import contacts.">
        <p>Ask an administrator for the contacts.import right.</p>
      </PageShell>
    );
  return <ImportForm kind="contacts" permissions={access.principal.permissions} />;
}
