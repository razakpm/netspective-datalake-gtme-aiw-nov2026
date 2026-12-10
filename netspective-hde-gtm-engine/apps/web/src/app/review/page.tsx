import { PageShell } from "../../components/shell/PageShell.js";
import { requirePermission } from "../../lib/authz.js";
import { ReviewQueue } from "./review-queue.js";

// The shared review queue (feature 002 T099): merge candidates and contact conflicts.
export default async function ReviewPage() {
  const access = await requirePermission("accounts.read");
  if (access.forbidden)
    return (
      <PageShell title="Forbidden" purpose="You do not have permission to view the review queue.">
        <p>Ask an administrator for the accounts.read right.</p>
      </PageShell>
    );
  return <ReviewQueue permissions={access.principal.permissions} />;
}
