import createClient, { type Middleware } from "openapi-fetch";
import { CatalogueApiError } from "../catalogue-http.js";
import type { paths as Accounts } from "./generated/002-accounts.js";
import type { paths as Contacts } from "./generated/002-contacts.js";
import type { paths as Signals } from "./generated/003-signals.js";
import type { paths as Hypotheses } from "./generated/004-hypotheses.js";
import type { paths as Capabilities } from "./generated/005-capabilities.js";
import type { paths as Claims } from "./generated/005-claims.js";
import type { paths as Offers } from "./generated/005-offers.js";
import type { paths as Workshops } from "./generated/007-workshops.js";
import type { paths as Qualification } from "./generated/008-qualification.js";
import type { paths as Content } from "./generated/009-content.js";
import type { paths as Replies } from "./generated/010-engagement.js";
import type { paths as Intent } from "./generated/011-intent.js";
import type { paths as Pipeline } from "./generated/012-pipeline.js";

// One typed client per contract over the same-origin proxy `/api/v1`, which attaches the session's ID token on
// the server (feature 013, research R-03). Every change carries an Idempotency-Key; a refusal throws the
// existing CatalogueApiError so the codes stay the single vocabulary for messages.

const withIdempotencyKey: Middleware = {
  onRequest({ request }) {
    if (
      request.method !== "GET" &&
      request.method !== "HEAD" &&
      !request.headers.has("idempotency-key")
    ) {
      request.headers.set("idempotency-key", globalThis.crypto.randomUUID());
    }
    return request;
  },
  async onResponse({ response }) {
    if (response.ok) return undefined;
    const problem = (await response
      .clone()
      .json()
      .catch(() => ({}))) as { codes?: unknown };
    const codes = Array.isArray(problem.codes)
      ? problem.codes.filter((c): c is string => typeof c === "string")
      : [];
    throw new CatalogueApiError(response.status, codes);
  },
};

export function createTypedClient<P extends object>() {
  // `Request` needs an absolute URL outside a browser page, so the origin is added when there is one.
  const origin = typeof window === "undefined" ? "" : window.location.origin;
  const client = createClient<P>({
    baseUrl: `${origin}/api/v1`,
    // Resolved on each call so a test can replace the global fetch after the client is created.
    fetch: (request) => globalThis.fetch(request),
  });
  client.use(withIdempotencyKey);
  return client;
}

export const typedApi = {
  accounts: createTypedClient<Accounts>(),
  contacts: createTypedClient<Contacts>(),
  signals: createTypedClient<Signals>(),
  hypotheses: createTypedClient<Hypotheses>(),
  capabilities: createTypedClient<Capabilities>(),
  claims: createTypedClient<Claims>(),
  offers: createTypedClient<Offers>(),
  workshops: createTypedClient<Workshops>(),
  qualification: createTypedClient<Qualification>(),
  content: createTypedClient<Content>(),
  replies: createTypedClient<Replies>(),
  intent: createTypedClient<Intent>(),
  pipeline: createTypedClient<Pipeline>(),
};
