"use client";
import { useEffect, useState } from "react";

// The public unsubscribe page (feature 009 US8): no sign-in. The page shows a generic message that reveals
// nothing about an address or whether the link matched, and one button that confirms.
export interface UnsubscribeApi {
  describe(token: string): Promise<{ organisation: string; message: string }>;
  perform(token: string): Promise<{ organisation: string; message: string }>;
}
const request = async (method: "GET" | "POST", token: string) => {
  const r = await fetch(`/api/public/unsubscribe/${encodeURIComponent(token)}`, {
    method,
    ...(method === "POST"
      ? { headers: { "content-type": "application/x-www-form-urlencoded" }, body: "" }
      : {}),
  });
  if (!r.ok) throw new Error(String(r.status));
  return (await r.json()) as { organisation: string; message: string };
};
export const browserUnsubscribeApi: UnsubscribeApi = {
  describe: (t) => request("GET", t),
  perform: (t) => request("POST", t),
};

export function UnsubscribeForm({
  token,
  api = browserUnsubscribeApi,
}: {
  token: string;
  api?: UnsubscribeApi;
}) {
  const [organisation, setOrganisation] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api
      .describe(token)
      .then((p) => setOrganisation(p.organisation))
      .catch(() => setError("This page is not available right now. Please try again later."));
  }, [api, token]);
  const confirm = async () => {
    try {
      setDone((await api.perform(token)).message);
    } catch {
      setError("Something went wrong. Please try again.");
    }
  };
  return (
    <main>
      <h1>Unsubscribe{organisation ? ` from ${organisation}` : ""}</h1>
      {error ? <p role="alert">{error}</p> : null}
      {done ? (
        <p role="status">{done}</p>
      ) : (
        <button type="button" onClick={() => void confirm()}>
          Unsubscribe me
        </button>
      )}
    </main>
  );
}
