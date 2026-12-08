import { PageShell } from "../../../../components/shell/PageShell.js";
import { requirePermission } from "../../../../lib/authz.js";
import { StakeholderView } from "../../../stakeholders/stakeholder-view.js";

export default async function AccountStakeholdersPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const access = await requirePermission("contacts.read");
  if (access.forbidden)
    return (
      <PageShell title="Forbidden" purpose="You do not have permission to view stakeholders.">
        <p>Ask an administrator for the contacts.read right.</p>
      </PageShell>
    );
  return <StakeholderView accountId={id} permissions={access.principal.permissions} />;
}
