import { redirect } from "next/navigation.js";
import { serverIdToken } from "../../auth/token.js";
import { fetchCurrentUser } from "../../lib/server-api.js";
import { QualificationsView } from "./qualifications-view.js";

// Qualifications: visible with qualification.read. The API enforces the permission on every call.
export default async function QualificationsPage() {
  const idToken = await serverIdToken();
  if (!idToken) redirect("/api/auth/signin");
  const me = await fetchCurrentUser(idToken);
  if (me === "unauthenticated") redirect("/api/auth/signin");
  if (me === "forbidden" || !me.permissions.includes("qualification.read")) {
    return (
      <main>
        <h1>Forbidden</h1>
        <p>You do not have permission to view qualifications.</p>
      </main>
    );
  }
  return <QualificationsView />;
}
