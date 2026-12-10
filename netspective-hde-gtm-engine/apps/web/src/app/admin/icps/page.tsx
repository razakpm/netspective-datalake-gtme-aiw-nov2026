import { PageShell } from "../../../components/shell/PageShell.js";
import { requirePermission } from "../../../lib/authz.js";
import { IcpDefinitions } from "./icp-definitions.js";

// ICP definitions as versioned configuration (feature 002 US6, task T099).
export default async function IcpDefinitionsPage() {
  const access = await requirePermission("icp.read");
  if (access.forbidden)
    return (
      <PageShell title="Forbidden" purpose="You do not have permission to view ICP definitions.">
        <p>Ask an administrator for the icp.read right.</p>
      </PageShell>
    );
  return <IcpDefinitions permissions={access.principal.permissions} />;
}
