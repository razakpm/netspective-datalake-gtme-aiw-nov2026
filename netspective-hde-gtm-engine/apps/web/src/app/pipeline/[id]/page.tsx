import { redirectToSignIn } from "../../../lib/sign-in-redirect.js";
import { serverIdToken } from "../../../auth/token.js";
import { fetchCurrentUser } from "../../../lib/server-api.js";
import { OpportunityView } from "../opportunity-view.js";

// One opportunity (feature 012): visible with opportunities.read. The API enforces every permission.
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const idToken = await serverIdToken();
  if (!idToken) return redirectToSignIn();
  const me = await fetchCurrentUser(idToken);
  if (me === "unauthenticated") return redirectToSignIn();
  if (me === "forbidden" || !me.permissions.includes("opportunities.read")) {
    return (
      <div>
        <h1>Forbidden</h1>
        <p>You do not have permission to view this page.</p>
      </div>
    );
  }
  const { id } = await params;
  return <OpportunityView id={id} permissions={me.permissions} />;
}
