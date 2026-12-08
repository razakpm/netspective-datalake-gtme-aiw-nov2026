import { redirectToSignIn } from "../../../lib/sign-in-redirect.js";
import { serverIdToken } from "../../../auth/token.js";
import { fetchCurrentUser } from "../../../lib/server-api.js";
import { ReplyPage } from "./reply-page.js";

// One reply (feature 010): visible with replies.read. Controls appear only for holders of each permission; the
// API enforces every permission regardless.
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const idToken = await serverIdToken();
  if (!idToken) return redirectToSignIn();
  const me = await fetchCurrentUser(idToken);
  if (me === "unauthenticated") return redirectToSignIn();
  if (me === "forbidden" || !me.permissions.includes("replies.read")) {
    return (
      <div>
        <h1>Forbidden</h1>
        <p>You do not have permission to view this page.</p>
      </div>
    );
  }
  const { id } = await params;
  return <ReplyPage id={id} permissions={me.permissions} />;
}
