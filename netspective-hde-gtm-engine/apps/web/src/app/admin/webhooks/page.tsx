import { redirect } from "next/navigation.js";
import { serverIdToken } from "../../../auth/token.js";
import { fetchCurrentUser } from "../../../lib/server-api.js";
import { WebhookSources } from "./webhook-sources.js";

// Webhook administration (feature 010): visible with webhooks.read; changes need webhooks.manage. The API
// enforces every permission regardless.
export default async function Page() {
  const idToken = await serverIdToken();
  if (!idToken) redirect("/api/auth/signin");
  const me = await fetchCurrentUser(idToken);
  if (me === "unauthenticated") redirect("/api/auth/signin");
  if (me === "forbidden" || !me.permissions.includes("webhooks.read")) {
    return (
      <main>
        <h1>Forbidden</h1>
        <p>You do not have permission to view this page.</p>
      </main>
    );
  }
  return <WebhookSources permissions={me.permissions} />;
}
