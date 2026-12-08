import { PageShell } from "../../components/shell/PageShell.js";
import { requirePermission } from "../../lib/authz.js";
import { StakeholderView } from "./stakeholder-view.js";

export default async function StakeholdersPage() {
  const access = await requirePermission("contacts.read");
  if (access.forbidden)
    return (
      <PageShell title="Forbidden" purpose="You do not have permission to view stakeholders.">
        <p>Ask an administrator for the contacts.read right.</p>
      </PageShell>
    );
  return <StakeholderView permissions={access.principal.permissions} />;
}
