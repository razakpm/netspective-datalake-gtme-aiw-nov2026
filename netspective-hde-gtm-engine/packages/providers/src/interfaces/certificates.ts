import { fail, type ProviderResult } from "./result.js";

// Fetching Amazon SNS signing certificates and visiting SNS subscription URLs (feature 010, research R-03).
// Both URLs come from inbound content, so the host is checked against a fixed allow-list BEFORE any network
// call: only `https://sns.<region>.amazonaws.com/…`. A URL off the list is refused without being fetched.

export interface CertificateFetcher {
  readonly name: string;
  /** The PEM at a certificate URL (`…/<name>.pem`). */
  fetch(url: string): Promise<ProviderResult<{ pem: string }>>;
  /** Visit an SNS subscription-confirmation URL, after an administrator confirmed it. */
  visit(url: string): Promise<ProviderResult<{ status: number }>>;
}

const SNS_CERT_URL = /^https:\/\/sns\.[a-z0-9-]+\.amazonaws\.com\/[A-Za-z0-9/_.-]+\.pem$/;
const SNS_ACTION_URL =
  /^https:\/\/sns\.[a-z0-9-]+\.amazonaws\.com\/\?Action=(ConfirmSubscription|Unsubscribe)&[A-Za-z0-9=&%._:-]*$/;

export const isAllowedCertificateUrl = (url: string): boolean =>
  SNS_CERT_URL.test(url) && !url.includes("..") && !url.includes("//", 8);
export const isAllowedSubscriptionUrl = (url: string): boolean =>
  SNS_ACTION_URL.test(url) && !url.includes("..");

export const refusedUrl = (): ProviderResult<never> => fail("url_not_allowed");
