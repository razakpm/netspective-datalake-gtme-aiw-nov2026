import { redirect } from "next/navigation.js";
import { serverIdToken } from "../../auth/token.js";
import { fetchCurrentUser } from "../../lib/server-api.js";
import { NbaQueue } from "./nba-queue.js";

// The next best action queue (feature 011): visible with intent.read. The API enforces every permission.
export default async function Page() {
  const idToken = await serverIdToken();
  if (!idToken) redirect("/api/auth/signin");
  const me = await fetchCurrentUser(idToken);
  if (me === "unauthenticated") redirect("/api/auth/signin");
  if (me === "forbidden" || !me.permissions.includes("intent.read")) {
    return (
      <main>
        <h1>Forbidden</h1>
        <p>You do not have permission to view this page.</p>
      </main>
    );
  }
  return <NbaQueue permissions={me.permissions} />;
}
