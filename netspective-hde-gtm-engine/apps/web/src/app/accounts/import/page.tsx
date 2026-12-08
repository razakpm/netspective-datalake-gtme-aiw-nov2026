import { PageShell } from "../../../components/shell/PageShell.js";
import { requirePermission } from "../../../lib/authz.js";
import { ImportForm } from "./import-form.js";

export default async function AccountImportPage() {
  const access = await requirePermission("accounts.import");
  if (access.forbidden)
    return (
      <PageShell title="Forbidden" purpose="You do not have permission to import accounts.">
        <p>Ask an administrator for the accounts.import right.</p>
      </PageShell>
    );
  return <ImportForm permissions={access.principal.permissions} />;
}
