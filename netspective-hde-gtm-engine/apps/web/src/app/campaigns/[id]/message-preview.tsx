"use client";
import type { Message } from "../../../lib/campaigns-api.js";

// A message preview (feature 009 US6, US8): the subject, the plain text (the HTML is shown as text, never
// rendered, so nothing in it can run), the header names, the findings and whether an approval covers it.
export function MessagePreview({ message }: { message: Message }) {
  return (
    <article aria-label={`Message ${message.id}`}>
      <h3>{message.subject}</h3>
      <p>
        Version {message.messageVersion} · {message.state} ·{" "}
        {message.covered ? "Covered by an approval" : "Not covered by an approval"}
        {message.skipCode ? ` · skipped: ${message.skipCode}` : ""}
      </p>
      <pre>{message.text}</pre>
      <details>
        <summary>HTML source</summary>
        <pre>{message.html}</pre>
      </details>
      <p>Headers: {message.headerNames.join(", ")}</p>
      {message.findings.length ? (
        <ul aria-label="Message findings">
          {message.findings.map((f, i) => (
            <li key={`${f.code}-${i}`}>{f.message ?? f.code}</li>
          ))}
        </ul>
      ) : null}
      {message.deliveryEvents.length ? (
        <p>Delivery: {message.deliveryEvents.map((e) => e.kind).join(", ")}</p>
      ) : null}
    </article>
  );
}
