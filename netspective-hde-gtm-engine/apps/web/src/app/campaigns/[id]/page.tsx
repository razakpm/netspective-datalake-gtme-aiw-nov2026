import { redirectToSignIn } from "../../../lib/sign-in-redirect.js";
import { serverIdToken } from "../../../auth/token.js";
import { fetchCurrentUser } from "../../../lib/server-api.js";
import { CampaignWorkspace } from "./campaign-workspace.js";

// One campaign: visible with campaigns.read. The controls appear only for holders of each permission; the API enforces every
// permission regardless.
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const idToken = await serverIdToken();
  if (!idToken) return redirectToSignIn();
  const me = await fetchCurrentUser(idToken);
  if (me === "unauthenticated") return redirectToSignIn();
  if (me === "forbidden" || !me.permissions.includes("campaigns.read")) {
    return (
      <div>
        <h1>Forbidden</h1>
        <p>You do not have permission to view this page.</p>
      </div>
    );
  }
  const { id } = await params;
  return <CampaignWorkspace id={id} permissions={me.permissions} userId={me.id} />;
}
