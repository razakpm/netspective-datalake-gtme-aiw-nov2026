import { redirect } from "next/navigation.js";
import { serverIdToken } from "../../../auth/token.js";
import { fetchCurrentUser } from "../../../lib/server-api.js";
import { QualificationWorkspace } from "./qualification-workspace.js";

// One qualification: visible with qualification.read. The controls appear only for holders of each
// permission, and the API enforces every permission regardless.
export default async function QualificationPage({ params }: { params: Promise<{ id: string }> }) {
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
  const { id } = await params;
  return <QualificationWorkspace id={id} permissions={me.permissions} />;
}
