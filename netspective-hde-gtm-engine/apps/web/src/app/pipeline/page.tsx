import { redirect } from "next/navigation.js";
import { serverIdToken } from "../../auth/token.js";
import { fetchCurrentUser } from "../../lib/server-api.js";
import { PipelineBoard } from "./pipeline-board.js";

// The pipeline board (feature 012): visible with opportunities.read. The API enforces every permission.
export default async function Page() {
  const idToken = await serverIdToken();
  if (!idToken) redirect("/api/auth/signin");
  const me = await fetchCurrentUser(idToken);
  if (me === "unauthenticated") redirect("/api/auth/signin");
  if (me === "forbidden" || !me.permissions.includes("opportunities.read")) {
    return (
      <main>
        <h1>Forbidden</h1>
        <p>You do not have permission to view this page.</p>
      </main>
    );
  }
  return <PipelineBoard permissions={me.permissions} />;
}
