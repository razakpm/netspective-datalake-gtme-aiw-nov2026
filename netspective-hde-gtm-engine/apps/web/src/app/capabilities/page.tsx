import { redirectToSignIn } from "../../lib/sign-in-redirect.js";
import { serverIdToken } from "../../auth/token.js";
import { fetchCurrentUser } from "../../lib/server-api.js";
import { CapabilitiesView } from "./capabilities-view.js";

// Capability catalogue: visible with capabilities.read. The API enforces the same permissions on every call.
export default async function CapabilitiesPage() {
  const idToken = await serverIdToken();
  if (!idToken) return redirectToSignIn();
  const me = await fetchCurrentUser(idToken);
  if (me === "unauthenticated") return redirectToSignIn();
  if (me === "forbidden" || !me.permissions.includes("capabilities.read")) {
    return (
      <div>
        <h1>Forbidden</h1>
        <p>You do not have permission to view capabilities.</p>
      </div>
    );
  }
  return <CapabilitiesView permissions={me.permissions} />;
}
