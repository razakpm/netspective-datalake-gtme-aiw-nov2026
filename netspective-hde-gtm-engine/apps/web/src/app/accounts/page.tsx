import { PageShell } from "../../components/shell/PageShell.js";
import { requirePermission } from "../../lib/authz.js";
import { AccountsView } from "./accounts-view.js";

export default async function AccountsPage() {
  const access = await requirePermission("accounts.read");
  if (access.forbidden)
    return (
      <PageShell title="Forbidden" purpose="You do not have permission to view accounts.">
        <p>Ask an administrator for the accounts.read right.</p>
      </PageShell>
    );
  return <AccountsView permissions={access.principal.permissions} />;
}
