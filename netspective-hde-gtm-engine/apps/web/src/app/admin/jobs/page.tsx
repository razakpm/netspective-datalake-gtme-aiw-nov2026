import { redirectToSignIn } from "../../../lib/sign-in-redirect.js";
import { serverIdToken } from "../../../auth/token.js";
import { fetchCurrentUser } from "../../../lib/server-api.js";
import { JobsView } from "./jobs-view.js";

// Visible only with jobs.read; the API enforces the same rule on every call.
export default async function JobsPage() {
  const idToken = await serverIdToken();
  if (!idToken) return redirectToSignIn();
  const me = await fetchCurrentUser(idToken);
  if (me === "unauthenticated") return redirectToSignIn();
  if (me === "forbidden" || !me.permissions.includes("jobs.read")) {
    return (
      <div>
        <h1>Forbidden</h1>
        <p>You do not have permission to view jobs.</p>
      </div>
    );
  }
  return <JobsView />;
}
