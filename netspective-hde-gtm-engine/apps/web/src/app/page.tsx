import { PageShell } from "../components/shell/PageShell.js";
import { requirePermission } from "../lib/authz.js";
import { WORKSPACES } from "../lib/workspaces.js";
import NoAccessPage from "./no-access/page.js";
import { HomeTiles } from "./home/home-tiles.js";

// The home dashboard (feature 013, US1). Server component: it shows the tiles the person's rights allow, and
// the no-access page when they hold no read right at all. Every tile reads through the API, which enforces rights.
const READ_RIGHTS = WORKSPACES.flatMap((w) => w.routes.map((r) => r.read));

export default async function HomePage() {
  const access = await requirePermission(READ_RIGHTS);
  if (access.forbidden) return <NoAccessPage />;
  return (
    <PageShell
      title="Home"
      purpose="What needs a decision now, across every workspace you can open."
    >
      <HomeTiles permissions={access.principal.permissions} />
    </PageShell>
  );
}
