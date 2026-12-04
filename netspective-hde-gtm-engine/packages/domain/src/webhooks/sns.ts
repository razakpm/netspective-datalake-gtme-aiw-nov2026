import { createVerify } from "node:crypto";
import { z } from "zod";
import { withinWindow } from "./window.js";

// Amazon SNS message verification (feature 010, research R-03). The canonical string follows the SNS
// documentation: for a Notification the keys Message, MessageId, Subject (only when present), Timestamp,
// TopicArn, Type; for a SubscriptionConfirmation or UnsubscribeConfirmation the keys Message, MessageId,
// SubscribeURL, Timestamp, Token, TopicArn, Type; each as "Key\nValue\n". SignatureVersion 2 (SHA256withRSA)
// only. The certificate PEM is fetched by the caller from an allow-listed URL.

export const SnsEnvelopeSchema = z
  .object({
    Type: z.enum(["Notification", "SubscriptionConfirmation", "UnsubscribeConfirmation"]),
    MessageId: z.string().min(1).max(200),
    TopicArn: z.string().regex(/^arn:aws:sns:[a-z0-9-]+:\d{12}:[A-Za-z0-9_-]{1,256}$/),
    Subject: z.string().max(200).optional(),
    Message: z.string(),
    Timestamp: z.string().min(1),
    SignatureVersion: z.string(),
    Signature: z.string().min(1),
    SigningCertURL: z.string().min(1),
    SubscribeURL: z.string().optional(),
    UnsubscribeURL: z.string().optional(),
    Token: z.string().optional(),
  })
  .passthrough();
export type SnsEnvelope = z.infer<typeof SnsEnvelopeSchema>;

export function snsCanonicalString(m: SnsEnvelope): string {
  const keys =
    m.Type === "Notification"
      ? [
          "Message",
          "MessageId",
          ...(m.Subject !== undefined ? ["Subject"] : []),
          "Timestamp",
          "TopicArn",
          "Type",
        ]
      : ["Message", "MessageId", "SubscribeURL", "Timestamp", "Token", "TopicArn", "Type"];
  return keys.map((k) => `${k}\n${String((m as Record<string, unknown>)[k] ?? "")}\n`).join("");
}

export type SnsCheck =
  | { ok: true }
  | {
      ok: false;
      code:
        | "signature_version_refused"
        | "signature_invalid"
        | "timestamp_outside_window"
        | "topic_not_allowed";
    };

/** Everything but the RSA check, which needs the fetched certificate. */
export function snsPrecheck(
  m: SnsEnvelope,
  allowedTopics: readonly string[],
  now: Date,
  windowSeconds: number,
): SnsCheck {
  if (m.SignatureVersion !== "2") return { ok: false, code: "signature_version_refused" };
  if (!allowedTopics.includes(m.TopicArn)) return { ok: false, code: "topic_not_allowed" };
  if (withinWindow(m.Timestamp, now, windowSeconds) !== "ok")
    return { ok: false, code: "timestamp_outside_window" };
  return { ok: true };
}

export function snsSignatureValid(m: SnsEnvelope, certificatePem: string): boolean {
  try {
    const v = createVerify("RSA-SHA256");
    v.update(snsCanonicalString(m), "utf8");
    return v.verify(certificatePem, m.Signature, "base64");
  } catch {
    return false;
  }
}
