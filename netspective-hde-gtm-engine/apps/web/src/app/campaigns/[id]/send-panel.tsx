"use client";
import { useState } from "react";
import { describeCatalogueError } from "../../../lib/catalogue-http.js";
import { NOTICE_TEXT, type Campaign, type CampaignsApi } from "../../../lib/campaigns-api.js";

// The send panel (feature 009 US7), shown only to holders of campaigns.send. Queueing needs an approval
// record over the exact messages; with sending off, queued messages wait.
export function SendPanel({
  api,
  campaign,
  onChange,
}: {
  api: CampaignsApi;
  campaign: Campaign;
  onChange: (c: Campaign) => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const queue = async () => {
    setError(null);
    try {
      onChange(await api.send(campaign.id));
    } catch (e) {
      setError(describeCatalogueError(e));
    }
  };
  return (
    <section aria-label="Send">
      <h2>Send</h2>
      {campaign.notices.includes("sending_off") ? <p>{NOTICE_TEXT["sending_off"]}</p> : null}
      {error ? <p role="alert">{error}</p> : null}
      <button
        type="button"
        data-mutates="true"
        disabled={campaign.state !== "approved"}
        onClick={() => void queue()}
      >
        Queue for sending
      </button>
    </section>
  );
}
