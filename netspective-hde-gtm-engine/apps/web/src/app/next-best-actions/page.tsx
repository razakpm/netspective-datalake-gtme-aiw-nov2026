import { redirectToSignIn } from "../../lib/sign-in-redirect.js";
import { serverIdToken } from "../../auth/token.js";
import { fetchCurrentUser } from "../../lib/server-api.js";
import { NbaQueue } from "./nba-queue.js";

// The next best action queue (feature 011): visible with intent.read. The API enforces every permission.
export default async function Page() {
  const idToken = await serverIdToken();
  if (!idToken) return redirectToSignIn();
  const me = await fetchCurrentUser(idToken);
  if (me === "unauthenticated") return redirectToSignIn();
  if (me === "forbidden" || !me.permissions.includes("intent.read")) {
    return (
      <div>
        <h1>Forbidden</h1>
        <p>You do not have permission to view this page.</p>
      </div>
    );
  }
  return <NbaQueue permissions={me.permissions} />;
}
