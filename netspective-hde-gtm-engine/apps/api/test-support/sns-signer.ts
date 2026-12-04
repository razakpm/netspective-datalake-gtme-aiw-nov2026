import { createSign, generateKeyPairSync } from "node:crypto";
import { snsCanonicalString, type SnsEnvelope } from "@gtm/domain";
import type { FakeCertificates } from "@gtm/providers";

// Signs synthetic SNS envelopes with a key generated per test run and registers its public key with the fake
// certificate fetcher (feature 010). Nothing calls AWS.
export const SNS_CERT_URL =
  "https://sns.us-east-1.amazonaws.com/SimpleNotificationService-test.pem";

export function snsSigner(certificates: FakeCertificates, now: () => Date) {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  certificates.register(SNS_CERT_URL, publicKey.export({ type: "spki", format: "pem" }).toString());
  let seq = 0;
  return (over: Partial<SnsEnvelope> & { Message: string; TopicArn: string }): SnsEnvelope => {
    const unsigned = {
      Type: "Notification",
      MessageId: `sns-${++seq}`,
      Timestamp: now().toISOString(),
      SignatureVersion: "2",
      Signature: "unsigned",
      SigningCertURL: SNS_CERT_URL,
      ...over,
    } as SnsEnvelope;
    const s = createSign("RSA-SHA256");
    s.update(snsCanonicalString(unsigned), "utf8");
    return { ...unsigned, Signature: s.sign(privateKey, "base64") };
  };
}
