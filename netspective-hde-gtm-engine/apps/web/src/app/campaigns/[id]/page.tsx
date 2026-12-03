import { redirect } from "next/navigation.js";
import { serverIdToken } from "../../../auth/token.js";
import { fetchCurrentUser } from "../../../lib/server-api.js";
import { CampaignWorkspace } from "./campaign-workspace.js";

// One campaign: visible with campaigns.read. The controls appear only for holders of each permission; the API enforces every
// permission regardless.
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const idToken = await serverIdToken();
  if (!idToken) redirect("/api/auth/signin");
  const me = await fetchCurrentUser(idToken);
  if (me === "unauthenticated") redirect("/api/auth/signin");
  if (me === "forbidden" || !me.permissions.includes("campaigns.read")) {
    return (
      <main>
        <h1>Forbidden</h1>
        <p>You do not have permission to view this page.</p>
      </main>
    );
  }
  const { id } = await params;
  return <CampaignWorkspace id={id} permissions={me.permissions} userId={me.id} />;
}
