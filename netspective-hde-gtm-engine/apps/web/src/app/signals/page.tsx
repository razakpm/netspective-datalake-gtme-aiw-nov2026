import { redirectToSignIn } from "../../lib/sign-in-redirect.js";
import { serverIdToken } from "../../auth/token.js";
import { fetchCurrentUser } from "../../lib/server-api.js";
import { SignalsView } from "./signals-view.js";

// Visible only with signals.read; the API enforces the same rule on every call.
export default async function SignalsPage() {
  const idToken = await serverIdToken();
  if (!idToken) return redirectToSignIn();
  const me = await fetchCurrentUser(idToken);
  if (me === "unauthenticated") return redirectToSignIn();
  if (me === "forbidden" || !me.permissions.includes("signals.read")) {
    return (
      <div>
        <h1>Forbidden</h1>
        <p>You do not have permission to view signals.</p>
      </div>
    );
  }
  return (
    <SignalsView
      canReview={me.permissions.includes("signals.review")}
      canRecord={me.permissions.includes("signals.record")}
    />
  );
}
