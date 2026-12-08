"use client";
import { useState } from "react";
import { describeCatalogueError } from "../../../lib/catalogue-http.js";
import type { ContentApi, ContentAsset } from "../../../lib/content-api.js";

// The content assistant (feature 009, research R-06). Advisory only: a draft is a new version that needs a
// person's review, and the same checks run on it. When it is off, hand-writing works unchanged.
export function AssistantPanel({
  api,
  asset,
  onDrafted,
}: {
  api: ContentApi;
  asset: ContentAsset;
  onDrafted: (a: ContentAsset) => void;
}) {
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const draft = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const a = await api.requestDraft(asset.opportunityId, asset.id);
      onDrafted(a);
      if (a.assistant && a.assistant.dropped > 0) {
        setNotice(
          `The draft had ${a.assistant.dropped} statement(s) removed: a fact must be an approved claim.`,
        );
      }
    } catch (e) {
      setNotice(describeCatalogueError(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section aria-label="Assistant">
      <h3>Assistant</h3>
      <p>
        The assistant drafts from approved claims only. Its draft needs review and cannot be sent.
      </p>
      <button type="button" onClick={() => void draft()} disabled={busy} data-mutates="true">
        Ask for a draft
      </button>
      {notice ? <p role="status">{notice}</p> : null}
    </section>
  );
}
