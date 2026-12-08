import { redirectToSignIn } from "../../lib/sign-in-redirect.js";
import { serverIdToken } from "../../auth/token.js";
import { fetchCurrentUser } from "../../lib/server-api.js";
import { KpiView } from "./kpi-view.js";
import { Reports } from "./reports.js";

// GTM analytics and saved reports (feature 012): visible with analytics.read. The API enforces every permission.
export default async function Page() {
  const idToken = await serverIdToken();
  if (!idToken) return redirectToSignIn();
  const me = await fetchCurrentUser(idToken);
  if (me === "unauthenticated") return redirectToSignIn();
  if (me === "forbidden" || !me.permissions.includes("analytics.read")) {
    return (
      <div>
        <h1>Forbidden</h1>
        <p>You do not have permission to view this page.</p>
      </div>
    );
  }
  return (
    <>
      <KpiView permissions={me.permissions} />
      <Reports />
    </>
  );
}
