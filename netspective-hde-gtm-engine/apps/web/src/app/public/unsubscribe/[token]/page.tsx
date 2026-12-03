import { UnsubscribeForm } from "./unsubscribe-form.js";

// Public unsubscribe page (feature 009, research R-12): no sign-in, no session, nothing echoed.
export default async function UnsubscribePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <UnsubscribeForm token={token} />;
}
