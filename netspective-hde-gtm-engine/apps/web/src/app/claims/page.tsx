import { redirectToSignIn } from "../../lib/sign-in-redirect.js";
import { serverIdToken } from "../../auth/token.js";
import { fetchCurrentUser } from "../../lib/server-api.js";
import { ClaimsView } from "./claims-view.js";

// Claim review queue: visible with claims.read. The API enforces the same permissions on every call;
// approve and reject controls only appear for designated approvers.
export default async function ClaimsPage() {
  const idToken = await serverIdToken();
  if (!idToken) return redirectToSignIn();
  const me = await fetchCurrentUser(idToken);
  if (me === "unauthenticated") return redirectToSignIn();
  if (me === "forbidden" || !me.permissions.includes("claims.read")) {
    return (
      <div>
        <h1>Forbidden</h1>
        <p>You do not have permission to view claims.</p>
      </div>
    );
  }
  return <ClaimsView permissions={me.permissions} userId={me.id} />;
}
