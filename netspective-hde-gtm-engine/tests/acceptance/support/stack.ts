import type { RoleKey } from "@gtm/domain";
import {
  buildIdentityFixture,
  type IdentityFixture,
} from "../../../apps/api/test-support/identity-fixture.js";

// One fresh composed stack per scenario (feature 014, research R-02): the real API with every module wired,
// an in-memory database, fake providers and a fixed clock. Nothing is shared between stacks.

export const ROLES = {
  operator: "gtm_operator",
  analyst: "research_analyst",
  sme: "technical_sme_reviewer",
  lead: "sales_service_lead",
  approver: "campaign_approver",
  admin: "administrator",
  executive: "read_only_executive",
} as const satisfies Record<string, RoleKey>;
export type RoleName = keyof typeof ROLES;

export interface Reply {
  status: number;
  json: <T = any>() => T; // eslint-disable-line @typescript-eslint/no-explicit-any
  body: string;
}
export type Caller = (
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
  url: string,
  payload?: unknown,
) => Promise<Reply>;

export interface AcceptanceStack {
  fx: IdentityFixture;
  /** An authenticated caller against `/api/v1` for the given role (a generated idempotency key per call). */
  as(role: RoleName): Caller;
  close(): Promise<void>;
}

/** Monday 2026-06-01, mid-morning UTC: a known week and month for every time-dependent step. */
export const FIXTURE_NOW = new Date("2026-06-01T10:00:00.000Z");

export async function freshStack(
  options: Parameters<typeof buildIdentityFixture>[0] = {},
): Promise<AcceptanceStack> {
  const fx = await buildIdentityFixture(options);
  fx.clock.now = new Date(FIXTURE_NOW);
  const tokens = new Map<RoleName, string>();
  for (const [name, key] of Object.entries(ROLES) as [RoleName, RoleKey][]) {
    const user = await fx.makeUser(`${name}@example.org`, [key]);
    tokens.set(name, user.token);
  }
  let n = 0;
  return {
    fx,
    as: (role) => async (method, url, payload) => {
      const res = await fx.app.inject({
        method,
        url: `/api/v1${url}`,
        headers: {
          authorization: `Bearer ${tokens.get(role)}`,
          "idempotency-key": `acceptance-${role}-${++n}-padding-key`,
        },
        payload: payload as object | undefined,
      });
      return { status: res.statusCode, json: <T>() => res.json() as T, body: res.body };
    },
    close: () => fx.app.close(),
  };
}
